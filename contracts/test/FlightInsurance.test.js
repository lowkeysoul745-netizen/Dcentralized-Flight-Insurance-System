// test/FlightInsurance.test.js
const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("FlightInsurance", () => {
  let contract, owner, user;

  beforeEach(async () => {
    [owner, user] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("FlightInsurance");
    contract = await Factory.deploy();

    // Seed the pool
    await contract.depositLiquidity({ value: ethers.parseEther("1.0") });
  });

  it("allows a user to buy a policy", async () => {
    const premium = ethers.parseEther("0.01");
    const futureDate = Math.floor(Date.now() / 1000) + 86400; // tomorrow

    await expect(
      contract.connect(user).buyPolicy("AA123", futureDate, "", {
        value: premium,
      })
    ).to.emit(contract, "PolicyPurchased");

    const policy = await contract.getPolicy(0);
    expect(policy.insured).to.equal(user.address);
    expect(policy.flightId).to.equal("AA123");
  });

  it("allows owner to trigger payout", async () => {
    const premium = ethers.parseEther("0.01");
    const futureDate = Math.floor(Date.now() / 1000) + 86400;

    await contract.connect(user).buyPolicy("AA123", futureDate, "", {
      value: premium,
    });

    const balanceBefore = await ethers.provider.getBalance(user.address);
    await contract.connect(owner).manualPayout(0);
    const balanceAfter = await ethers.provider.getBalance(user.address);

    expect(balanceAfter).to.be.greaterThan(balanceBefore);
  });

  it("rejects payout from non-owner", async () => {
    const premium = ethers.parseEther("0.01");
    const futureDate = Math.floor(Date.now() / 1000) + 86400;
    await contract.connect(user).buyPolicy("AA123", futureDate, "", {
      value: premium,
    });

    await expect(
      contract.connect(user).manualPayout(0)
    ).to.be.revertedWithCustomError(contract, "OwnableUnauthorizedAccount");
  });
});