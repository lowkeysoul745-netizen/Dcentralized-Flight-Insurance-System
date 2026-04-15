const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");

async function main() {
  const [deployer, treasury] = await ethers.getSigners();

  console.log("Deploying with:", deployer.address);
  console.log(
    "Balance:",
    ethers.formatEther(await ethers.provider.getBalance(deployer.address)),
    "ETH"
  );

  const Oracle = await ethers.getContractFactory("MockFlightOracle");
  const oracle = await Oracle.deploy();
  await oracle.waitForDeployment();
  console.log("MockFlightOracle deployed to:", await oracle.getAddress());

  const Insurance = await ethers.getContractFactory("FlightInsurance");
  const insurance = await Insurance.deploy(
    await oracle.getAddress(),
    treasury.address
  );
  await insurance.waitForDeployment();
  console.log("FlightInsurance deployed to:", await insurance.getAddress());

  const seedAmount = ethers.parseEther("5.0");
  await insurance.connect(deployer).invest({ value: seedAmount });
  console.log("Pool seeded with 5.0 ETH via investor shares");

  const deployment = {
    insurance: await insurance.getAddress(),
    oracle: await oracle.getAddress(),
    treasury: treasury.address,
    network: "hardhat",
  };
  const outputPath = path.resolve(
    __dirname,
    "..",
    "..",
    "frontend",
    "deployment.local.json"
  );
  fs.writeFileSync(outputPath, JSON.stringify(deployment, null, 2));
  console.log("Frontend deployment file written to:", outputPath);

  console.log("\nAdd to your .env.local in the React app:");
  console.log(`VITE_CONTRACT_ADDRESS=${deployment.insurance}`);
  console.log(`VITE_ORACLE_ADDRESS=${deployment.oracle}`);
  console.log(`VITE_TREASURY_ADDRESS=${treasury.address}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
