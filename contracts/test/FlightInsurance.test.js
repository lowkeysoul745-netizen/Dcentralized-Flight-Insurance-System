const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("FlightInsurance", () => {
  let contract, oracle, owner, user, otherUser, treasury;

  const getFlightId = (flightNumber) =>
    ethers.keccak256(ethers.toUtf8Bytes(flightNumber));

  beforeEach(async () => {
    [owner, user, otherUser, treasury] = await ethers.getSigners();

    const OracleFactory = await ethers.getContractFactory("MockFlightOracle");
    oracle = await OracleFactory.deploy();

    const InsuranceFactory = await ethers.getContractFactory("FlightInsurance");
    contract = await InsuranceFactory.deploy(
      await oracle.getAddress(),
      treasury.address
    );

    await contract.connect(owner).invest({ value: ethers.parseEther("1.0") });
  });

  it("allows a user to buy a basic policy", async () => {
    const flightId = getFlightId("SG999");
    const purchaseTimestamp = await time.latest();

    await expect(
      contract
        .connect(user)
        .buyPolicy(flightId, 0, "", {
          value: await contract.getRequiredPremium(0),
        })
    ).to.emit(contract, "PolicyPurchased");

    const policy = await contract.getPolicy(0);
    expect(policy.insured).to.equal(user.address);
    expect(policy.flightId).to.equal(flightId);
    expect(policy.departureTime).to.equal(purchaseTimestamp + 10n);
    expect(policy.tier).to.equal(0n);
    expect(policy.payoutAmount).to.equal(ethers.parseEther("0.0125"));
    expect(await contract.lockedLiquidity()).to.equal(ethers.parseEther("0.0125"));
  });

  it("allows the insured user to file a claim after departure", async () => {
    const flightId = getFlightId("UK501");

    await contract
      .connect(user)
      .buyPolicy(flightId, 0, "", {
        value: await contract.getRequiredPremium(0),
      });

    const { departureTime } = await contract.getPolicy(0);

    await time.increaseTo(departureTime);

    const balanceBefore = await ethers.provider.getBalance(user.address);
    await contract.connect(user).fileClaim(0);
    const balanceAfter = await ethers.provider.getBalance(user.address);

    expect(balanceAfter).to.be.greaterThan(balanceBefore);
    expect((await contract.getPolicy(0)).status).to.equal(1n);
    expect(await contract.lockedLiquidity()).to.equal(0n);
  });

  it("rejects claim from a non-policy owner", async () => {
    const flightId = getFlightId("UK501");

    await contract
      .connect(user)
      .buyPolicy(flightId, 0, "", {
        value: await contract.getRequiredPremium(0),
      });

    const { departureTime } = await contract.getPolicy(0);

    await time.increaseTo(departureTime);

    await expect(contract.connect(otherUser).fileClaim(0)).to.be.revertedWith(
      "Not policy owner"
    );
  });

  it("rejects claim before the flight departs", async () => {
    const flightId = getFlightId("UK501");

    await contract
      .connect(user)
      .buyPolicy(flightId, 0, "", {
        value: await contract.getRequiredPremium(0),
      });

    await expect(contract.connect(user).fileClaim(0)).to.be.revertedWith(
      "Flight not yet departed"
    );
  });

  it("rejects a purchase with the wrong tier premium", async () => {
    await expect(
      contract.connect(user).buyPolicy(getFlightId("SG999"), 1, "", {
        value: ethers.parseEther("0.01"),
      })
    ).to.be.revertedWith("Incorrect premium");
  });
});
