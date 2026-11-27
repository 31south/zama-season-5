import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  const deployedBattleship = await deploy("ConfidentialBattleship", {
    from: deployer,
    log: true,
  });

  console.log(`ConfidentialBattleship contract: `, deployedBattleship.address);
  console.log(
    `Next step: set VITE_CONTRACT_ADDRESS=${deployedBattleship.address} in frontend/.env`,
  );
};
export default func;
func.id = "deploy_confidentialBattleship"; // id required to prevent reexecution
func.tags = ["ConfidentialBattleship"];
