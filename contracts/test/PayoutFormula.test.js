const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("FlightInsurance payout formula", () => {
  let contract;
  let treasury;

  beforeEach(async () => {
    [, treasury] = await ethers.getSigners();
    const OracleFactory = await ethers.getContractFactory("MockFlightOracle");
    const oracle = await OracleFactory.deploy();

    const Factory = await ethers.getContractFactory("FlightInsurance");
    contract = await Factory.deploy(await oracle.getAddress(), treasury.address);
  });

  const cases = [
    { tier: 0, delay: 0, expected: "0.0" },
    { tier: 0, delay: 2 * 3600, expected: "0.0025" },
    { tier: 0, delay: 4 * 3600, expected: "0.005" },
    { tier: 0, delay: 6 * 3600, expected: "0.0075" },
    { tier: 0, delay: 12 * 3600, expected: "0.01" },
    { tier: 0, delay: 24 * 3600, expected: "0.0125" },
    { tier: 1, delay: 0, expected: "0.0" },
    { tier: 1, delay: 2 * 3600, expected: "0.015625" },
    { tier: 1, delay: 4 * 3600, expected: "0.03125" },
    { tier: 1, delay: 6 * 3600, expected: "0.046875" },
    { tier: 1, delay: 12 * 3600, expected: "0.0625" },
    { tier: 1, delay: 24 * 3600, expected: "0.078125" },
  ];

  for (const testCase of cases) {
    const tierLabel = testCase.tier === 0 ? "Basic" : "Premium";
    it(`computes ${tierLabel} payout for delay ${testCase.delay} seconds`, async () => {
      expect(
        await contract.computePayout(testCase.tier, testCase.delay)
      ).to.equal(ethers.parseEther(testCase.expected));
    });
  }

  it("treats exactly two hours as the minor delay bracket", async () => {
    expect(await contract.getTimeMultiplierBps(2 * 3600)).to.equal(2500n);
    expect(await contract.computePayout(0, 2 * 3600)).to.equal(
      ethers.parseEther("0.0025")
    );
  });

  it("treats exactly twenty-four hours as the full compensation bracket", async () => {
    expect(await contract.getTimeMultiplierBps(24 * 3600)).to.equal(12500n);
    expect(await contract.computePayout(1, 24 * 3600)).to.equal(
      ethers.parseEther("0.078125")
    );
  });
});
