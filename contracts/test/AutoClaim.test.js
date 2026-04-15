const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("FlightInsurance auto-claim", () => {
  let contract, oracle, owner, insured, outsider, treasury;

  const getFlightId = (flightNumber) =>
    ethers.keccak256(ethers.toUtf8Bytes(flightNumber));

  async function buyPolicyForFlight(flightNumber, tier = 0) {
    const premium = await contract.getRequiredPremium(tier);
    await contract
      .connect(insured)
      .buyPolicy(getFlightId(flightNumber), tier, "", {
        value: premium,
      });
    return (await contract.getPolicy(0)).departureTime;
  }

  beforeEach(async () => {
    [owner, insured, outsider, treasury] = await ethers.getSigners();

    const OracleFactory = await ethers.getContractFactory("MockFlightOracle");
    oracle = await OracleFactory.deploy();

    const InsuranceFactory = await ethers.getContractFactory("FlightInsurance");
    contract = await InsuranceFactory.deploy(
      await oracle.getAddress(),
      treasury.address
    );

    await contract.connect(owner).invest({ value: ethers.parseEther("10.0") });
  });

  it("rejects claims for on-time flights", async () => {
    const departureTime = await buyPolicyForFlight("AI202");
    await time.increaseTo(departureTime);

    await expect(contract.connect(insured).fileClaim(0)).to.be.revertedWith(
      "Delay below payout threshold"
    );
  });

  it("rejects claims below the payout threshold", async () => {
    const departureTime = await buyPolicyForFlight("AI505");
    await time.increaseTo(departureTime);

    await expect(contract.connect(insured).fileClaim(0)).to.be.revertedWith(
      "Delay below payout threshold"
    );
  });

  it("pays the correct amount for a minor delay", async () => {
    const departureTime = await buyPolicyForFlight("UK501", 1);
    await time.increaseTo(departureTime);

    const balanceBefore = await ethers.provider.getBalance(insured.address);
    await contract.connect(insured).fileClaim(0);
    const balanceAfter = await ethers.provider.getBalance(insured.address);

    expect(balanceAfter - balanceBefore).to.be.greaterThan(
      ethers.parseEther("0.015")
    );
    expect((await contract.getPolicy(0)).status).to.equal(1n);
  });

  it("pays the correct amount for a moderate delay", async () => {
    const departureTime = await buyPolicyForFlight("SG777");
    await time.increaseTo(departureTime);

    await expect(contract.connect(insured).fileClaim(0))
      .to.emit(contract, "ClaimPaid")
      .withArgs(0, insured.address, ethers.parseEther("0.005"), 15000);
  });

  it("pays the correct amount for a significant delay", async () => {
    const departureTime = await buyPolicyForFlight("6E123");
    await time.increaseTo(departureTime);

    await expect(contract.connect(insured).fileClaim(0))
      .to.emit(contract, "ClaimPaid")
      .withArgs(0, insured.address, ethers.parseEther("0.0075"), 24000);
  });

  it("pays the correct amount for a severe delay", async () => {
    const departureTime = await buyPolicyForFlight("UK888");
    await time.increaseTo(departureTime);

    await expect(contract.connect(insured).fileClaim(0))
      .to.emit(contract, "ClaimPaid")
      .withArgs(0, insured.address, ethers.parseEther("0.01"), 45000);
  });

  it("pays the correct amount for full compensation flights", async () => {
    const departureTime = await buyPolicyForFlight("SG999");
    await time.increaseTo(departureTime);

    await expect(contract.connect(insured).fileClaim(0))
      .to.emit(contract, "ClaimPaid")
      .withArgs(0, insured.address, ethers.parseEther("0.0125"), 90000);
  });

  it("treats cancelled flights as full compensation", async () => {
    const departureTime = await buyPolicyForFlight("6E000");
    await time.increaseTo(departureTime);

    await expect(contract.connect(insured).fileClaim(0))
      .to.emit(contract, "ClaimPaid")
      .withArgs(0, insured.address, ethers.parseEther("0.0125"), 86400);
  });

  it("rejects a second claim on the same policy", async () => {
    const departureTime = await buyPolicyForFlight("SG999");
    await time.increaseTo(departureTime);

    await contract.connect(insured).fileClaim(0);

    await expect(contract.connect(insured).fileClaim(0)).to.be.revertedWith(
      "Policy not claimable"
    );
  });

  it("rejects claims before departure", async () => {
    await buyPolicyForFlight("SG999");

    await expect(contract.connect(insured).fileClaim(0)).to.be.revertedWith(
      "Flight not yet departed"
    );
  });

  it("rejects claims from non-insured users", async () => {
    const departureTime = await buyPolicyForFlight("SG999");
    await time.increaseTo(departureTime);

    await expect(contract.connect(outsider).fileClaim(0)).to.be.revertedWith(
      "Not policy owner"
    );
  });
});
