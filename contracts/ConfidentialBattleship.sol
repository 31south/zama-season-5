// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title ConfidentialBattleship
/// @author 31south
/// @notice Two-player Battleship on a 6x6 board where both fleets stay encrypted onchain.
/// @dev Each fleet is an encrypted 36-bit mask (one bit per cell, ships of sizes 3+2+2 = 7 cells).
///      Shots are resolved with FHE operations on the encrypted board; only the hit/miss result
///      of the fired cell (and running hit counts / winner code) ever become publicly decryptable.
///      The board itself is never revealed: a player can decrypt only their own fleet.
///
///      Fleet legality (exactly 7 occupied cells) is enforced onchain with an FHE population
///      count. An illegal fleet is silently replaced by a fully-occupied board, so cheating
///      only ever helps the opponent. Ship *shapes* (contiguity, sizes 3/2/2) are not enforced
///      onchain — see BATTLESHIP.md for the rationale.
///
///      The winner is determined onchain: an encrypted winner code (0 = none, 1 = player1,
///      2 = player2) is updated on every shot and made publicly decryptable. Anyone may then
///      call `finalizeGame` with the public decryption result; the contract verifies the KMS
///      signatures before recording the winner, so the outcome is verifiable by anyone.
contract ConfidentialBattleship is ZamaEthereumConfig {
    /// @notice Board width/height in cells.
    uint8 public constant BOARD_SIZE = 6;
    /// @notice Total cells on the board (BOARD_SIZE * BOARD_SIZE).
    uint8 public constant CELL_COUNT = 36;
    /// @notice Occupied cells in a legal fleet (ships of size 3 + 2 + 2).
    uint8 public constant SHIP_CELLS = 7;
    uint64 internal constant FULL_BOARD = (uint64(1) << 36) - 1;

    enum Phase {
        WaitingForPlayers,
        Placing,
        Active,
        Finished
    }

    struct Game {
        address player1;
        address player2;
        Phase phase;
        address currentTurn;
        // Encrypted fleet bitmasks (bit i = cell i occupied). Owner-decryptable only.
        euint64 board1;
        euint64 board2;
        // Whether each submitted fleet had exactly SHIP_CELLS occupied cells. Publicly decryptable.
        ebool fleetValid1;
        ebool fleetValid2;
        bool placed1;
        bool placed2;
        // Plaintext bitmasks of cells each player has already fired at (shots are public).
        uint64 shotsBy1;
        uint64 shotsBy2;
        // Encrypted hit counts, publicly decryptable after every shot.
        euint64 hitsBy1;
        euint64 hitsBy2;
        // Result of the most recent shot. Publicly decryptable.
        ebool lastShotHit;
        // 0 = no winner yet, 1 = player1, 2 = player2. Publicly decryptable.
        euint8 winnerCode;
        // Set by finalizeGame once the winner code has been verified onchain.
        address winner;
    }

    mapping(uint256 gameId => Game game) private _games;
    /// @notice Id that will be assigned to the next created game.
    uint256 public nextGameId;

    /// @notice A new game was created.
    /// @param gameId Id of the new game.
    /// @param player1 Creator of the game (player1).
    event GameCreated(uint256 indexed gameId, address indexed player1);
    /// @notice A second player joined a game.
    /// @param gameId Id of the game.
    /// @param player2 Player who joined as player2.
    event GameJoined(uint256 indexed gameId, address indexed player2);
    /// @notice A player submitted their encrypted fleet.
    /// @param gameId Id of the game.
    /// @param player Player who placed their fleet.
    event FleetPlaced(uint256 indexed gameId, address indexed player);
    /// @notice Both fleets are placed; the battle phase has begun.
    /// @param gameId Id of the game.
    event GameStarted(uint256 indexed gameId);
    /// @notice A shot was fired at a cell.
    /// @param gameId Id of the game.
    /// @param shooter Player who fired.
    /// @param cell Target cell index (0..35).
    event ShotFired(uint256 indexed gameId, address indexed shooter, uint8 indexed cell);
    /// @notice The winner was verified onchain and the game is finished.
    /// @param gameId Id of the game.
    /// @param winner Winning player.
    event GameFinished(uint256 indexed gameId, address indexed winner);

    error GameNotFound();
    error WrongPhase();
    error NotAPlayer();
    error CannotPlayYourself();
    error FleetAlreadyPlaced();
    error NotYourTurn();
    error InvalidCell();
    error CellAlreadyTargeted();
    error NoWinnerYet();

    // ---------------------------------------------------------------------
    // Game setup
    // ---------------------------------------------------------------------

    /// @notice Create a new game. The caller becomes player1.
    /// @return gameId The id of the new game.
    function createGame() external returns (uint256 gameId) {
        gameId = nextGameId;
        ++nextGameId;
        Game storage game = _games[gameId];
        game.player1 = msg.sender;
        game.phase = Phase.WaitingForPlayers;

        game.hitsBy1 = FHE.asEuint64(0);
        game.hitsBy2 = FHE.asEuint64(0);
        game.winnerCode = FHE.asEuint8(0);
        FHE.allowThis(game.hitsBy1);
        FHE.allowThis(game.hitsBy2);
        FHE.allowThis(game.winnerCode);
        FHE.makePubliclyDecryptable(game.hitsBy1);
        FHE.makePubliclyDecryptable(game.hitsBy2);
        FHE.makePubliclyDecryptable(game.winnerCode);

        emit GameCreated(gameId, msg.sender);
    }

    /// @notice Join an existing game as player2.
    /// @param gameId The game to join.
    function joinGame(uint256 gameId) external {
        Game storage game = _getGame(gameId);
        if (game.phase != Phase.WaitingForPlayers) revert WrongPhase();
        if (msg.sender == game.player1) revert CannotPlayYourself();

        game.player2 = msg.sender;
        game.phase = Phase.Placing;

        emit GameJoined(gameId, msg.sender);
    }

    // ---------------------------------------------------------------------
    // Fleet placement
    // ---------------------------------------------------------------------

    /// @notice Submit your encrypted fleet.
    /// @param gameId The game to place a fleet in.
    /// @param encBoard Encrypted 36-bit fleet mask (bit i = cell i, cell = row * 6 + col).
    /// @param inputProof Proof for the encrypted input.
    /// @dev The contract counts the occupied cells under FHE. A fleet with exactly SHIP_CELLS
    ///      occupied cells is stored as-is; any other fleet is replaced by a fully-occupied
    ///      board (every opponent shot will hit), so an illegal placement can never help.
    ///      The validity flag is publicly decryptable so anyone can verify the fleet was legal.
    function placeFleet(uint256 gameId, externalEuint64 encBoard, bytes calldata inputProof) external {
        Game storage game = _getGame(gameId);
        if (game.phase != Phase.Placing) revert WrongPhase();
        bool isPlayer1 = msg.sender == game.player1;
        if (!isPlayer1 && msg.sender != game.player2) revert NotAPlayer();
        if (isPlayer1 ? game.placed1 : game.placed2) revert FleetAlreadyPlaced();

        // Ignore any bits outside the 36-cell board.
        euint64 board = FHE.and(FHE.fromExternal(encBoard, inputProof), FULL_BOARD);
        ebool valid = FHE.eq(_popcount64(board), uint64(SHIP_CELLS));
        euint64 storedBoard = FHE.select(valid, board, FHE.asEuint64(FULL_BOARD));

        FHE.allowThis(storedBoard);
        FHE.allow(storedBoard, msg.sender);
        FHE.allowThis(valid);
        FHE.makePubliclyDecryptable(valid);

        if (isPlayer1) {
            game.board1 = storedBoard;
            game.fleetValid1 = valid;
            game.placed1 = true;
        } else {
            game.board2 = storedBoard;
            game.fleetValid2 = valid;
            game.placed2 = true;
        }

        emit FleetPlaced(gameId, msg.sender);

        if (game.placed1 && game.placed2) {
            game.phase = Phase.Active;
            game.currentTurn = game.player1;
            emit GameStarted(gameId);
        }
    }

    // ---------------------------------------------------------------------
    // Gameplay
    // ---------------------------------------------------------------------

    /// @notice Fire at a cell on the opponent's board.
    /// @param gameId The game to fire in.
    /// @param cell Target cell index (0..35, cell = row * 6 + col).
    /// @dev The hit check runs entirely on the encrypted board. After the shot, the hit/miss
    ///      result, the shooter's hit count, and the winner code are publicly decryptable,
    ///      so the frontend (and anyone else) can read the outcome without any key.
    function fire(uint256 gameId, uint8 cell) external {
        Game storage game = _getGame(gameId);
        if (game.phase != Phase.Active) revert WrongPhase();
        if (msg.sender != game.currentTurn) revert NotYourTurn();
        if (cell > CELL_COUNT - 1) revert InvalidCell();

        bool isPlayer1 = msg.sender == game.player1;
        uint64 shotBit = uint64(1) << cell;
        uint64 shots = isPlayer1 ? game.shotsBy1 : game.shotsBy2;
        if (shots & shotBit != 0) revert CellAlreadyTargeted();

        euint64 opponentBoard = isPlayer1 ? game.board2 : game.board1;
        ebool isHit = FHE.ne(FHE.and(opponentBoard, shotBit), uint64(0));

        // Clear the targeted cell so a hit can never be counted twice.
        opponentBoard = FHE.and(opponentBoard, ~shotBit);
        FHE.allowThis(opponentBoard);
        FHE.allow(opponentBoard, isPlayer1 ? game.player2 : game.player1);

        euint64 hits = FHE.add(isPlayer1 ? game.hitsBy1 : game.hitsBy2, FHE.asEuint64(isHit));
        FHE.allowThis(hits);
        FHE.makePubliclyDecryptable(hits);

        euint8 newWinnerCode = FHE.select(
            FHE.eq(hits, uint64(SHIP_CELLS)),
            FHE.asEuint8(isPlayer1 ? uint8(1) : uint8(2)),
            game.winnerCode
        );
        FHE.allowThis(newWinnerCode);
        FHE.makePubliclyDecryptable(newWinnerCode);

        FHE.allowThis(isHit);
        FHE.makePubliclyDecryptable(isHit);

        if (isPlayer1) {
            game.board2 = opponentBoard;
            game.hitsBy1 = hits;
            game.shotsBy1 = shots | shotBit;
        } else {
            game.board1 = opponentBoard;
            game.hitsBy2 = hits;
            game.shotsBy2 = shots | shotBit;
        }
        game.lastShotHit = isHit;
        game.winnerCode = newWinnerCode;
        game.currentTurn = isPlayer1 ? game.player2 : game.player1;

        emit ShotFired(gameId, msg.sender, cell);
    }

    /// @notice Finalize a game once a player has hit all SHIP_CELLS ship cells.
    /// @param gameId The game to finalize.
    /// @param abiEncodedCleartexts ABI-encoded public decryption of the winner code
    ///        (as returned by the relayer's publicDecrypt).
    /// @param decryptionProof KMS signatures over the decryption result.
    /// @dev Callable by anyone. The KMS signatures are verified onchain, so the recorded
    ///      winner cannot be forged.
    function finalizeGame(
        uint256 gameId,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) external {
        Game storage game = _getGame(gameId);
        if (game.phase != Phase.Active) revert WrongPhase();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = euint8.unwrap(game.winnerCode);
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);

        uint8 code = abi.decode(abiEncodedCleartexts, (uint8));
        if (code != 1 && code != 2) revert NoWinnerYet();

        game.winner = code == 1 ? game.player1 : game.player2;
        game.phase = Phase.Finished;

        emit GameFinished(gameId, game.winner);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Public (non-encrypted) state of a game.
    /// @param gameId The game to read.
    /// @return player1 Creator of the game.
    /// @return player2 Second player (zero address until someone joins).
    /// @return phase Current game phase.
    /// @return currentTurn Player whose turn it is to fire.
    /// @return shotsBy1 Plaintext bitmask of cells player1 has fired at.
    /// @return shotsBy2 Plaintext bitmask of cells player2 has fired at.
    /// @return winner Verified winner (zero address until finalized).
    function getGame(
        uint256 gameId
    )
        external
        view
        returns (
            address player1,
            address player2,
            Phase phase,
            address currentTurn,
            uint64 shotsBy1,
            uint64 shotsBy2,
            address winner
        )
    {
        Game storage game = _getGame(gameId);
        return (game.player1, game.player2, game.phase, game.currentTurn, game.shotsBy1, game.shotsBy2, game.winner);
    }

    /// @notice Encrypted fleet handle for a player (decryptable only by that player).
    /// @param gameId The game to read.
    /// @param player The player whose fleet handle to return.
    /// @return The encrypted fleet bitmask handle.
    function getBoard(uint256 gameId, address player) external view returns (euint64) {
        Game storage game = _getGame(gameId);
        if (player == game.player1) return game.board1;
        if (player == game.player2) return game.board2;
        revert NotAPlayer();
    }

    /// @notice Whether a player's submitted fleet was legal (publicly decryptable).
    /// @param gameId The game to read.
    /// @param player The player whose fleet validity to return.
    /// @return The encrypted validity flag handle.
    function getFleetValid(uint256 gameId, address player) external view returns (ebool) {
        Game storage game = _getGame(gameId);
        if (player == game.player1) return game.fleetValid1;
        if (player == game.player2) return game.fleetValid2;
        revert NotAPlayer();
    }

    /// @notice Encrypted hit count for a player (publicly decryptable).
    /// @param gameId The game to read.
    /// @param player The player whose hit count to return.
    /// @return The encrypted hit count handle.
    function getHits(uint256 gameId, address player) external view returns (euint64) {
        Game storage game = _getGame(gameId);
        if (player == game.player1) return game.hitsBy1;
        if (player == game.player2) return game.hitsBy2;
        revert NotAPlayer();
    }

    /// @notice Result of the most recent shot (publicly decryptable).
    /// @param gameId The game to read.
    /// @return The encrypted hit/miss flag handle.
    function getLastShotHit(uint256 gameId) external view returns (ebool) {
        return _getGame(gameId).lastShotHit;
    }

    /// @notice Encrypted winner code: 0 = none, 1 = player1, 2 = player2 (publicly decryptable).
    /// @param gameId The game to read.
    /// @return The encrypted winner code handle.
    function getWinnerCode(uint256 gameId) external view returns (euint8) {
        return _getGame(gameId).winnerCode;
    }

    /// @notice Helper for frontends: cell index from row/column.
    /// @param row Board row (0..5).
    /// @param col Board column (0..5).
    /// @return The cell index (row * BOARD_SIZE + col).
    function cellIndex(uint8 row, uint8 col) public pure returns (uint8) {
        return row * BOARD_SIZE + col;
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _getGame(uint256 gameId) internal view returns (Game storage game) {
        if (!(gameId < nextGameId)) revert GameNotFound();
        game = _games[gameId];
    }

    /// @dev Population count of an encrypted 64-bit value (SWAR algorithm under FHE).
    function _popcount64(euint64 x) internal returns (euint64) {
        x = FHE.sub(x, FHE.and(FHE.shr(x, 1), uint64(0x5555555555555555)));
        x = FHE.add(FHE.and(x, uint64(0x3333333333333333)), FHE.and(FHE.shr(x, 2), uint64(0x3333333333333333)));
        x = FHE.and(FHE.add(x, FHE.shr(x, 4)), uint64(0x0F0F0F0F0F0F0F0F));
        x = FHE.add(x, FHE.shr(x, 8));
        x = FHE.add(x, FHE.shr(x, 16));
        x = FHE.add(x, FHE.shr(x, 32));
        return FHE.and(x, uint64(0x7F));
    }
}
