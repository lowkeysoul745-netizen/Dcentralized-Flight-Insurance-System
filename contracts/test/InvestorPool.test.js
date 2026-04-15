const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("FlightInsurance investor pool", () => {
  let contract, oracle, owner, investorA, investorB, user, treasury;

  const getFlightId = (flightNumber) =>
    ethers.keccak256(ethers.toUtf8Bytes(flightNumber));

  async function buyPolicy(flightNumber, tier = 0, premium = "auto") {
    await contract
      .connect(user)
      .buyPolicy(getFlightId(flightNumber), tier, "", {
        value:
          premium === "auto"
            ? await contract.getRequiredPremium(tier)
            : ethers.parseEther(premium),
      });
    return (await contract.getPolicy(0)).departureTime;
  }

  beforeEach(async () => {
    [owner, investorA, investorB, user, treasury] = await ethers.getSigners();

    const OracleFactory = await ethers.getContractFactory("MockFlightOracle");
    oracle = await OracleFactory.deploy();

    const InsuranceFactory = await ethers.getContractFactory("FlightInsurance");
    contract = await InsuranceFactory.deploy(
      await oracle.getAddress(),
      treasury.address
    );
  });

  it("invest increases the caller's shares", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });
    expect(await contract.shares(investorA.address)).to.equal(
      ethers.parseEther("1")
    );
  });

  it("two investors receive proportional shares", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });
    await contract.connect(investorB).invest({ value: ethers.parseEther("2") });

    expect(await contract.shares(investorA.address)).to.equal(
      ethers.parseEther("1")
    );
    expect(await contract.shares(investorB.address)).to.equal(
      ethers.parseEther("2")
    );
  });

  it("policy premiums increase the pool balance", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });
    const before = await contract.poolBalance();

    await buyPolicy("SG999");

    expect(await contract.poolBalance()).to.be.greaterThan(before);
  });

  it("withdraw returns ETH proportional to shares", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });
    await contract.connect(investorB).invest({ value: ethers.parseEther("1") });

    const balanceBefore = await ethers.provider.getBalance(investorA.address);
    await contract
      .connect(investorA)
      .withdraw(ethers.parseEther("0.5"));
    const balanceAfter = await ethers.provider.getBalance(investorA.address);

    expect(balanceAfter).to.be.greaterThan(balanceBefore - ethers.parseEther("1"));
    expect(await contract.shares(investorA.address)).to.equal(
      ethers.parseEther("0.5")
    );
  });

  it("withdraw fails when shareAmount exceeds the investor balance", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });

    await expect(
      contract.connect(investorA).withdraw(ethers.parseEther("2"))
    ).to.be.revertedWith("Insufficient shares");
  });

  it("lockedLiquidity increases when a policy is bought", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });

    await buyPolicy("SG999");

    expect(await contract.lockedLiquidity()).to.equal(
      ethers.parseEther("0.0125")
    );
  });

  it("lockedLiquidity decreases after a successful claim", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });
    const departureTime = await buyPolicy("SG999");

    expect(await contract.lockedLiquidity()).to.equal(
      ethers.parseEther("0.0125")
    );

    await time.increaseTo(departureTime);
    await contract.connect(user).fileClaim(0);

    expect(await contract.lockedLiquidity()).to.equal(0n);
  });

  it("lockedLiquidity decreases after a policy expires", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });
    const departureTime = await buyPolicy("AI202");

    await time.increaseTo(departureTime + 30n * 24n * 3600n + 1n);
    await contract.expirePolicy(0);

    expect((await contract.getPolicy(0)).status).to.equal(2n);
    expect(await contract.lockedLiquidity()).to.equal(0n);
  });

  it("investors cannot withdraw locked liquidity", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });
    await buyPolicy("SG999");

    await expect(
      contract.connect(investorA).withdraw(ethers.parseEther("1"))
    ).to.be.revertedWith("Locked liquidity remains");
  });

  it("share price increases after premium income", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });
    const priceBefore =
      ((await contract.availableLiquidity()) * 10n ** 18n) /
      (await contract.totalShares());

    const departureTime = await buyPolicy("AI202");
    await time.increaseTo(departureTime + 30n * 24n * 3600n + 1n);
    await contract.expirePolicy(0);

    const priceAfter =
      ((await contract.availableLiquidity()) * 10n ** 18n) /
      (await contract.totalShares());

    expect(priceAfter).to.be.greaterThan(priceBefore);
  });

  it("multiple investors can withdraw correctly after a claim", async () => {
    await contract.connect(investorA).invest({ value: ethers.parseEther("1") });
    await contract.connect(investorB).invest({ value: ethers.parseEther("1") });
    const departureTime = await buyPolicy("SG999");

    await time.increaseTo(departureTime);
    await contract.connect(user).fileClaim(0);

    await expect(
      contract.connect(investorA).withdraw(ethers.parseEther("1"))
    ).to.emit(contract, "Withdrawn");
    await expect(
      contract.connect(investorB).withdraw(ethers.parseEther("1"))
    ).to.emit(contract, "Withdrawn");
  });

  it("invest reverts when zero ETH is supplied", async () => {
    await expect(contract.connect(investorA).invest()).to.be.revertedWith(
      "Must send ETH"
    );
  });
});
