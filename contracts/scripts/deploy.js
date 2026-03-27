const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with:", deployer.address);
  console.log(
    "Balance:",
    ethers.formatEther(await ethers.provider.getBalance(deployer.address)),
    "ETH"
  );

  // Deploy the contract
  const FlightInsurance = await ethers.getContractFactory("FlightInsurance");
  const contract = await FlightInsurance.deploy();
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  console.log("FlightInsurance deployed to:", address);

  // Seed the pool with some ETH so buyPolicy() can pass the solvency check
  const seedAmount = ethers.parseEther("0.1");
  const tx = await contract.depositLiquidity({ value: seedAmount });
  await tx.wait();
  console.log("Pool seeded with 0.1 ETH");

  // Save the address for the frontend
  console.log("\nAdd to your .env.local in the React app:");
  console.log(`VITE_CONTRACT_ADDRESS=${address}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});