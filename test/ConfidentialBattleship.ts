import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { ConfidentialBattleship, ConfidentialBattleship__factory } from "../types";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";

type Signers = {
  deployer: HardhatEthersSigner;
  alice: HardhatEthersSigner; // player1
  bob: HardhatEthersSigner; // player2
};

// Phase enum mirrors the contract: 0 WaitingForPlayers, 1 Placing, 2 Active, 3 Finished
const PHASE = { WaitingForPlayers: 0, Placing: 1, Active: 2, Finished: 3 } as const;

const FULL_BOARD = (1n << 36n) - 1n;

// Fleets as cell lists (cell = row * 6 + col). Ships of size 3 + 2 + 2 = 7 cells.
const ALICE_FLEET = [0, 1, 2, 6, 7, 12, 13]; // row0: 0-2, row1: 6-7, row2: 12-13
const BOB_FLEET = [22, 23, 28, 29, 33, 34, 35]; // row3: 22-23, row4: 28-29, row5: 33-35

function maskOf(cells: number[]): bigint {
  return cells.reduce((mask, cell) => mask | (1n << BigInt(cell)), 0n);
}

async function deployFixture() {
  const factory = (await ethers.getContractFactory("ConfidentialBattleship")) as ConfidentialBattleship__factory;
  const battleship = (await factory.deploy()) as ConfidentialBattleship;
  const battleshipAddress = await battleship.getAddress();
  return { battleship, battleshipAddress };
}

describe("ConfidentialBattleship", function () {
  let signers: Signers;
  let battleship: ConfidentialBattleship;
  let battleshipAddress: string;

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { deployer: ethSigners[0], alice: ethSigners[1], bob: ethSigners[2] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn(`This hardhat test suite cannot run on Sepolia Testnet`);
      this.skip();
    }
    ({ battleship, battleshipAddress } = await deployFixture());
  });

  async function createAndJoin(): Promise<bigint> {
    const gameId = await battleship.nextGameId();
    await (await battleship.connect(signers.alice).createGame()).wait();
    await (await battleship.connect(signers.bob).joinGame(gameId)).wait();
    return gameId;
  }

  async function placeFleet(gameId: bigint, player: HardhatEthersSigner, cells: number[]) {
    const enc = await fhevm.createEncryptedInput(battleshipAddress, player.address).add64(maskOf(cells)).encrypt();
    await (await battleship.connect(player).placeFleet(gameId, enc.handles[0], enc.inputProof)).wait();
  }

  async function startGame(): Promise<bigint> {
    const gameId = await createAndJoin();
    await placeFleet(gameId, signers.alice, ALICE_FLEET);
    await placeFleet(gameId, signers.bob, BOB_FLEET);
    return gameId;
  }

  async function phaseOf(gameId: bigint): Promise<number> {
    const [, , phase] = await battleship.getGame(gameId);
    return Number(phase);
  }

  it("creates and joins a game, moving through the setup phases", async function () {
    const gameId = await battleship.nextGameId();

    await expect(battleship.connect(signers.alice).createGame())
      .to.emit(battleship, "GameCreated")
      .withArgs(gameId, signers.alice.address);
    expect(await phaseOf(gameId)).to.eq(PHASE.WaitingForPlayers);

    // A player cannot join their own game.
    await expect(battleship.connect(signers.alice).joinGame(gameId)).to.be.revertedWithCustomError(
      battleship,
      "CannotPlayYourself",
    );

    await expect(battleship.connect(signers.bob).joinGame(gameId))
      .to.emit(battleship, "GameJoined")
      .withArgs(gameId, signers.bob.address);
    expect(await phaseOf(gameId)).to.eq(PHASE.Placing);

    // A third player cannot join a full game.
    await expect(battleship.connect(signers.deployer).joinGame(gameId)).to.be.revertedWithCustomError(
      battleship,
      "WrongPhase",
    );
  });

  it("accepts legal fleets and starts the game", async function () {
    const gameId = await createAndJoin();

    await placeFleet(gameId, signers.alice, ALICE_FLEET);
    expect(await phaseOf(gameId)).to.eq(PHASE.Placing);

    await placeFleet(gameId, signers.bob, BOB_FLEET);
    expect(await phaseOf(gameId)).to.eq(PHASE.Active);

    // Both fleets were legal (exactly 7 occupied cells) — publicly verifiable.
    const valid1 = await battleship.getFleetValid(gameId, signers.alice.address);
    const valid2 = await battleship.getFleetValid(gameId, signers.bob.address);
    expect(await fhevm.publicDecryptEbool(valid1)).to.eq(true);
    expect(await fhevm.publicDecryptEbool(valid2)).to.eq(true);

    // Player1 fires first; score starts at 0-0.
    const [, , , currentTurn] = await battleship.getGame(gameId);
    expect(currentTurn).to.eq(signers.alice.address);
    const hits1 = await battleship.getHits(gameId, signers.alice.address);
    expect(await fhevm.publicDecryptEuint(FhevmType.euint64, hits1)).to.eq(0n);
  });

  it("rejects an illegal fleet by replacing it with a fully-occupied board", async function () {
    const gameId = await createAndJoin();

    // Alice submits only 5 cells — illegal.
    await placeFleet(gameId, signers.alice, [0, 1, 2, 6, 7]);
    await placeFleet(gameId, signers.bob, BOB_FLEET);

    const valid1 = await battleship.getFleetValid(gameId, signers.alice.address);
    expect(await fhevm.publicDecryptEbool(valid1)).to.eq(false);

    // Alice can decrypt her own board and sees it was replaced by a full board:
    // every cell Bob fires at will hit, so the illegal placement only hurt her.
    const board1 = await battleship.getBoard(gameId, signers.alice.address);
    const clearBoard1 = await fhevm.userDecryptEuint(FhevmType.euint64, board1, battleshipAddress, signers.alice);
    expect(clearBoard1).to.eq(FULL_BOARD);
  });

  it("resolves a miss and a hit without revealing the board, alternating turns", async function () {
    const gameId = await startGame();

    // Alice fires at cell 0 — empty on Bob's board → miss.
    await (await battleship.connect(signers.alice).fire(gameId, 0)).wait();
    const lastHit1 = await battleship.getLastShotHit(gameId);
    expect(await fhevm.publicDecryptEbool(lastHit1)).to.eq(false);
    const hitsAfterMiss = await battleship.getHits(gameId, signers.alice.address);
    expect(await fhevm.publicDecryptEuint(FhevmType.euint64, hitsAfterMiss)).to.eq(0n);

    // Turn passed to Bob; Alice cannot fire again.
    await expect(battleship.connect(signers.alice).fire(gameId, 1)).to.be.revertedWithCustomError(
      battleship,
      "NotYourTurn",
    );

    // Bob fires at cell 35 — empty on Alice's board → miss.
    await (await battleship.connect(signers.bob).fire(gameId, 35)).wait();
    const lastHit2 = await battleship.getLastShotHit(gameId);
    expect(await fhevm.publicDecryptEbool(lastHit2)).to.eq(false);

    // Alice fires at cell 22 — occupied on Bob's board → hit, score 1.
    await (await battleship.connect(signers.alice).fire(gameId, 22)).wait();
    const lastHit3 = await battleship.getLastShotHit(gameId);
    expect(await fhevm.publicDecryptEbool(lastHit3)).to.eq(true);
    const hitsAfterHit = await battleship.getHits(gameId, signers.alice.address);
    expect(await fhevm.publicDecryptEuint(FhevmType.euint64, hitsAfterHit)).to.eq(1n);
  });

  it("prevents firing twice at the same cell and firing off the board", async function () {
    const gameId = await startGame();

    await (await battleship.connect(signers.alice).fire(gameId, 10)).wait();
    await (await battleship.connect(signers.bob).fire(gameId, 10)).wait();

    await expect(battleship.connect(signers.alice).fire(gameId, 10)).to.be.revertedWithCustomError(
      battleship,
      "CellAlreadyTargeted",
    );
    await expect(battleship.connect(signers.alice).fire(gameId, 36)).to.be.revertedWithCustomError(
      battleship,
      "InvalidCell",
    );
  });

  it("keeps each fleet private: the opponent cannot decrypt it", async function () {
    const gameId = await startGame();

    const aliceBoard = await battleship.getBoard(gameId, signers.alice.address);
    // Alice can decrypt her own fleet...
    const clear = await fhevm.userDecryptEuint(FhevmType.euint64, aliceBoard, battleshipAddress, signers.alice);
    expect(clear).to.eq(maskOf(ALICE_FLEET));

    // ...but Bob cannot.
    let threw = false;
    try {
      await fhevm.userDecryptEuint(FhevmType.euint64, aliceBoard, battleshipAddress, signers.bob);
    } catch {
      threw = true;
    }
    expect(threw).to.eq(true);
  });

  it("cannot finalize before anyone has won", async function () {
    const gameId = await startGame();
    await (await battleship.connect(signers.alice).fire(gameId, 22)).wait(); // one hit, game not over

    const winnerHandle = await battleship.getWinnerCode(gameId);
    const res = await fhevm.publicDecrypt([winnerHandle]);
    expect(res.clearValues[winnerHandle as `0x${string}`]).to.eq(0n);

    // The decryption proof is genuine, but winner code 0 means no winner yet.
    await expect(
      battleship.finalizeGame(gameId, res.abiEncodedClearValues, res.decryptionProof),
    ).to.be.revertedWithCustomError(battleship, "NoWinnerYet");
  });

  it("plays a full game to completion and finalizes the winner onchain", async function () {
    const gameId = await startGame();

    // Alice systematically hits every cell of Bob's fleet; Bob fires only misses.
    const bobMisses = [35, 34, 33, 32, 31, 30];
    for (let i = 0; i < BOB_FLEET.length; i++) {
      await (await battleship.connect(signers.alice).fire(gameId, BOB_FLEET[i])).wait();
      const lastHit = await battleship.getLastShotHit(gameId);
      expect(await fhevm.publicDecryptEbool(lastHit)).to.eq(true);
      if (i < bobMisses.length) {
        await (await battleship.connect(signers.bob).fire(gameId, bobMisses[i])).wait();
      }
    }

    // Score is public: Alice 7, Bob 0.
    const hits1 = await battleship.getHits(gameId, signers.alice.address);
    const hits2 = await battleship.getHits(gameId, signers.bob.address);
    expect(await fhevm.publicDecryptEuint(FhevmType.euint64, hits1)).to.eq(7n);
    expect(await fhevm.publicDecryptEuint(FhevmType.euint64, hits2)).to.eq(0n);

    // Winner code publicly decrypts to 1 (player1 = Alice)...
    const winnerHandle = await battleship.getWinnerCode(gameId);
    const res = await fhevm.publicDecrypt([winnerHandle]);
    expect(res.clearValues[winnerHandle as `0x${string}`]).to.eq(1n);

    // ...and anyone can finalize: the contract verifies the KMS signatures onchain.
    await expect(
      battleship.connect(signers.deployer).finalizeGame(gameId, res.abiEncodedClearValues, res.decryptionProof),
    )
      .to.emit(battleship, "GameFinished")
      .withArgs(gameId, signers.alice.address);

    const [, , phase, , , , winner] = await battleship.getGame(gameId);
    expect(Number(phase)).to.eq(PHASE.Finished);
    expect(winner).to.eq(signers.alice.address);

    // No more shots after the game is finished.
    await expect(battleship.connect(signers.bob).fire(gameId, 20)).to.be.revertedWithCustomError(
      battleship,
      "WrongPhase",
    );
  });
});
