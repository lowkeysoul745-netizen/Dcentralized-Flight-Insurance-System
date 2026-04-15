const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("MockFlightOracle", () => {
  let oracle;

  const getFlightId = (flightNumber) =>
    ethers.keccak256(ethers.toUtf8Bytes(flightNumber));

  beforeEach(async () => {
    const Factory = await ethers.getContractFactory("MockFlightOracle");
    oracle = await Factory.deploy();
  });

  async function expectDelay(flightNumber, expectedSeconds, expectedCancelled) {
    const [delaySeconds, cancelled] = await oracle.getFlightDelay(
      getFlightId(flightNumber)
    );

    expect(delaySeconds).to.equal(expectedSeconds);
    expect(cancelled).to.equal(expectedCancelled);
  }

  it("returns zero delay for on-time flights", async () => {
    await expectDelay("AI202", 0n, false);
    expect(await oracle.getDelayCategory(getFlightId("AI202"))).to.equal(0n);
  });

  it("returns below-threshold delays under two hours", async () => {
    await expectDelay("AI505", 45n * 60n, false);
    expect(await oracle.getDelayCategory(getFlightId("AI505"))).to.equal(1n);
  });

  it("returns minor delays between two and four hours", async () => {
    await expectDelay("UK501", 130n * 60n, false);
    expect(await oracle.getDelayCategory(getFlightId("UK501"))).to.equal(2n);
  });

  it("returns moderate delays between four and six hours", async () => {
    await expectDelay("SG777", 250n * 60n, false);
    expect(await oracle.getDelayCategory(getFlightId("SG777"))).to.equal(3n);
  });

  it("returns significant delays between six and twelve hours", async () => {
    await expectDelay("6E123", 400n * 60n, false);
    expect(await oracle.getDelayCategory(getFlightId("6E123"))).to.equal(4n);
  });

  it("returns severe delays between twelve and twenty-four hours", async () => {
    await expectDelay("UK888", 750n * 60n, false);
    expect(await oracle.getDelayCategory(getFlightId("UK888"))).to.equal(5n);
  });

  it("returns full compensation delays at twenty-four hours or more", async () => {
    await expectDelay("SG999", 1500n * 60n, false);
    expect(await oracle.getDelayCategory(getFlightId("SG999"))).to.equal(6n);
  });

  it("returns cancelled flights distinctly", async () => {
    const [delaySeconds, cancelled] = await oracle.getFlightDelay(
      getFlightId("6E000")
    );

    expect(delaySeconds).to.equal(ethers.MaxUint256);
    expect(cancelled).to.equal(true);
    expect(await oracle.getDelayCategory(getFlightId("6E000"))).to.equal(7n);
  });

  it("stores exactly twenty-three flight records", async () => {
    expect(await oracle.totalFlights()).to.equal(23n);
  });
});
