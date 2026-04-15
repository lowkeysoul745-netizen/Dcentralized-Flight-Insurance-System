# AGENT IMPLEMENTATION PLAN — Decentralized Flight Delay Insurance

## Meta

```yaml
project: FlightDelayInsurance
version: 2.0.0
language: Solidity ^0.8.20
framework: Hardhat
network_target: Hardhat local → Sepolia testnet
execution_model: sequential — complete each phase fully before starting the next
agent_rules:
  - never skip a verification step
  - never begin Phase N+1 if any test in Phase N is failing
  - all changes must preserve existing passing tests
  - emit a PHASE_COMPLETE signal after every phase with a summary of what changed
```

---

## Project State (as of handoff)

```yaml
status: MVP prototype — centralized, admin-driven
entry_contract: contracts/core/FlightInsurance.sol
test_file: contracts/test/FlightInsurance.test.js
deploy_script: contracts/scripts/deploy.js
known_bugs:
  - id: BUG-01
    severity: critical
    location: FlightInsurance.sol buyPolicy() ~line 95–116
    description: Solvency check runs BEFORE platform fee is transferred out. Contract can approve a policy based on a balance it no longer holds after the fee is sent.
    fix: Transfer platform fee FIRST, then check remaining balance >= payout amount.

  - id: BUG-02
    severity: critical
    location: hardhat.config.js line 7
    description: Test path set to ./test but actual tests live in contracts/test — 0 tests currently execute.
    fix: Change testMatch or paths in hardhat.config.js to include contracts/test/**/*.js

  - id: BUG-03
    severity: medium
    location: FlightInsurance.sol manualPayout() ~line 131
    description: No check that block.timestamp >= policy.departureTime before paying out. An owner can pay out before the flight even departs.
    fix: Add require(block.timestamp >= policy.departureTime, "Flight not yet departed").

  - id: BUG-04
    severity: low
    location: FlightInsurance.sol ~line 19
    description: PolicyStatus.Expired is declared in the enum but never assigned anywhere.
    fix: Either wire it to an expiry function or remove it to avoid dead code confusion.

missing_features:
  - Investor role with liquidity pool and yield tracking
  - MockFlightOracle contract with 23 hardcoded flight records
  - On-chain payout formula (Base × TimeMultiplier × TierMultiplier)
  - Auto-claim function that replaces manualPayout entirely
  - Policy tier system (Basic vs Premium)
```

---

## Payout Formula (implement exactly as specified)

```
Payout = baseCoverage × timeMultiplier × tierMultiplier
```

### Policy Tiers

| Tier    | baseCoverage (ETH) | tierMultiplier |
|---------|--------------------|----------------|
| Basic   | 0.01 ETH           | 1.0×           |
| Premium | 0.025 ETH          | 2.5×           |

### Time Multipliers

| Delay Duration       | timeMultiplier | Label              |
|----------------------|----------------|--------------------|
| < 2 hours            | 0              | Below threshold    |
| 2 hours – 3:59       | 0.25           | Minor delay        |
| 4 hours – 5:59       | 0.50           | Moderate delay     |
| 6 hours – 11:59      | 0.75           | Significant delay  |
| 12 hours – 23:59     | 1.00           | Severe delay       |
| >= 24 hours OR cancel| 1.25           | Full + compensation|

### Multiplier encoding in Solidity

```solidity
// Use basis points to avoid floating point: 1.0 = 10000, 0.25 = 2500, 1.25 = 12500
uint256 constant BASIS = 10000;

function getTimeMultiplierBps(uint256 delaySeconds) internal pure returns (uint256) {
    uint256 h = delaySeconds / 3600;
    if (h < 2)  return 0;
    if (h < 4)  return 2500;
    if (h < 6)  return 5000;
    if (h < 12) return 7500;
    if (h < 24) return 10000;
    return 12500;
}

function getTierMultiplierBps(PolicyTier tier) internal pure returns (uint256) {
    if (tier == PolicyTier.Premium) return 25000; // 2.5×
    return 10000; // Basic 1.0×
}

function computePayout(PolicyTier tier, uint256 delaySeconds) internal pure returns (uint256) {
    uint256 base = (tier == PolicyTier.Premium) ? 0.025 ether : 0.01 ether;
    uint256 tMult = getTimeMultiplierBps(delaySeconds);
    uint256 pMult = getTierMultiplierBps(tier);
    return (base * tMult * pMult) / (BASIS * BASIS);
}
```

---

## Mock Flight Data (23 records — hardcode in MockFlightOracle.sol)

```
Distribution:
  - 5 flights: on time (delay = 0 min)
  - 3 flights: below threshold (delay 30–89 min)
  - 3 flights: minor delay (delay 120–239 min = 2–3h 59m)
  - 3 flights: moderate delay (delay 240–359 min = 4–5h 59m)
  - 3 flights: significant delay (delay 360–719 min = 6–11h 59m)
  - 3 flights: severe delay (delay 720–1439 min = 12–23h 59m)
  - 3 flights: full + compensation (delay >= 1440 min OR cancelled)
```

```solidity
// Struct stored in MockFlightOracle
struct FlightRecord {
    bytes32 flightId;       // keccak256 of flight number string
    string  flightNumber;   // e.g. "AI202"
    string  origin;         // IATA code e.g. "BOM"
    string  destination;    // IATA code e.g. "DEL"
    uint256 scheduledDep;   // Unix timestamp
    uint256 actualDep;      // Unix timestamp (0 if cancelled)
    bool    cancelled;
    string  airline;
}
```

### Flight Records Table

| # | flightNumber | origin | destination | airline              | scheduledDep offset | actualDep offset | cancelled | Category              |
|---|-------------|--------|-------------|----------------------|--------------------|--------------------|-----------|----------------------|
| 1 | AI202       | BOM    | DEL         | Air India            | T+0                | T+0                | false     | On time              |
| 2 | 6E441       | DEL    | BLR         | IndiGo               | T+0                | T+0                | false     | On time              |
| 3 | SG101       | BLR    | HYD         | SpiceJet             | T+0                | T+0                | false     | On time              |
| 4 | UK835       | MAA    | CCU         | Vistara              | T+0                | T+0                | false     | On time              |
| 5 | IX302       | COK    | BOM         | Air Asia India       | T+0                | T+0                | false     | On time              |
| 6 | AI505       | DEL    | JAI         | Air India            | T+0                | T+45m              | false     | Below threshold      |
| 7 | 6E881       | BLR    | PNQ         | IndiGo               | T+0                | T+60m              | false     | Below threshold      |
| 8 | SG220       | HYD    | DEL         | SpiceJet             | T+0                | T+80m              | false     | Below threshold      |
| 9 | UK501       | BOM    | GOI         | Vistara              | T+0                | T+130m             | false     | Minor delay          |
| 10| AI314       | CCU    | BLR         | Air India            | T+0                | T+180m             | false     | Minor delay          |
| 11| 6E992       | DEL    | BOM         | IndiGo               | T+0                | T+220m             | false     | Minor delay          |
| 12| SG777       | BLR    | DEL         | SpiceJet             | T+0                | T+250m             | false     | Moderate delay       |
| 13| AI890       | BOM    | CCU         | Air India            | T+0                | T+300m             | false     | Moderate delay       |
| 14| UK109       | DEL    | MAA         | Vistara              | T+0                | T+340m             | false     | Moderate delay       |
| 15| 6E123       | HYD    | BLR         | IndiGo               | T+0                | T+400m             | false     | Significant delay    |
| 16| AI671       | GOI    | DEL         | Air India            | T+0                | T+540m             | false     | Significant delay    |
| 17| SG350       | BOM    | JAI         | SpiceJet             | T+0                | T+690m             | false     | Significant delay    |
| 18| UK888       | BLR    | BOM         | Vistara              | T+0                | T+750m             | false     | Severe delay         |
| 19| AI112       | DEL    | COK         | Air India            | T+0                | T+900m             | false     | Severe delay         |
| 20| 6E007       | MAA    | BLR         | IndiGo               | T+0                | T+1200m            | false     | Severe delay         |
| 21| SG999       | CCU    | DEL         | SpiceJet             | T+0                | T+1500m            | false     | Full + compensation  |
| 22| AI404       | BOM    | DEL         | Air India            | T+0                | T+1800m            | false     | Full + compensation  |
| 23| 6E000       | DEL    | BLR         | IndiGo               | T+0                | 0 (cancelled)      | true      | Full + compensation  |

```
Note: T = block.timestamp at deployment. All offsets are in minutes.
Encode scheduledDep = block.timestamp and actualDep = block.timestamp + (offset * 60).
For cancelled flight (#23): actualDep = 0, cancelled = true.
```

---

## Phase 1 — Fix All Known Bugs

```yaml
phase: 1
name: Bug Fixes
goal: Get all existing tests passing; fix solvency bug; clean dead code
files_to_modify:
  - hardhat.config.js
  - contracts/core/FlightInsurance.sol
  - package.json
success_criteria:
  - npx hardhat test reports 0 failures and > 0 passing
  - buyPolicy solvency check happens AFTER fee transfer
  - manualPayout rejects calls where block.timestamp < policy.departureTime
  - PolicyStatus.Expired is either wired or removed
  - package.json test script runs hardhat test
```

### Step 1.1 — Fix hardhat.config.js test path

```diff
// hardhat.config.js
- paths: { tests: "./test" }
+ paths: { tests: "./contracts/test" }
```

### Step 1.2 — Fix package.json test script

```diff
- "test": "echo \"Error: no test specified\" && exit 1"
+ "test": "npx hardhat test"
```

### Step 1.3 — Fix solvency order in buyPolicy()

```solidity
// BEFORE (buggy):
require(address(this).balance >= policy.payoutAmount, "Insufficient pool");
(bool feeOk,) = owner().call{value: platformFee}("");

// AFTER (fixed):
(bool feeOk,) = owner().call{value: platformFee}("");
require(feeOk, "Fee transfer failed");
require(address(this).balance >= policy.payoutAmount, "Insufficient pool liquidity");
```

### Step 1.4 — Add departure time guard to manualPayout()

```solidity
function manualPayout(uint256 policyId) external onlyOwner {
    Policy storage policy = policies[policyId];
    require(policy.status == PolicyStatus.Active, "Policy not active");
    require(block.timestamp >= policy.departureTime, "Flight not yet departed");
    // ... rest of payout logic
}
```

### Step 1.5 — Wire or remove PolicyStatus.Expired

```solidity
// Option A: remove it (simplest for now)
enum PolicyStatus { Active, Claimed, Expired }
// Change to:
enum PolicyStatus { Active, Claimed }

// Option B: add an expiry function (preferred)
uint256 constant EXPIRY_WINDOW = 30 days;

function expirePolicy(uint256 policyId) external {
    Policy storage policy = policies[policyId];
    require(policy.status == PolicyStatus.Active, "Not active");
    require(block.timestamp > policy.departureTime + EXPIRY_WINDOW, "Not expired yet");
    policy.status = PolicyStatus.Expired;
    // return premium to pool (do NOT refund user — flight happened, they just didn't claim)
}
```

### Step 1.6 — Verification

```bash
npx hardhat compile        # must produce 0 errors
npx hardhat test           # must report > 0 passing, 0 failing
```

### Phase 1 exit condition

```
PHASE_COMPLETE signal: emit only when `npx hardhat test` passes with 0 failures.
Summary must include: number of tests passing, list of bugs fixed by ID.
```

---

## Phase 2 — MockFlightOracle Contract

```yaml
phase: 2
name: Mock Oracle
goal: Deploy a standalone read-only contract holding all 23 flight records
new_files:
  - contracts/oracle/MockFlightOracle.sol
  - contracts/test/MockFlightOracle.test.js
success_criteria:
  - MockFlightOracle deploys without errors
  - getFlightDelay(flightId) returns correct delay in seconds for all 23 records
  - Cancelled flights return type CANCELLED regardless of timestamps
  - 8 tests passing in MockFlightOracle.test.js (one per delay category + cancelled)
```

### MockFlightOracle.sol skeleton

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract MockFlightOracle {

    enum DelayCategory {
        OnTime,           // 0
        BelowThreshold,   // 1 — < 2h
        MinorDelay,       // 2 — 2–4h
        ModerateDelay,    // 3 — 4–6h
        SignificantDelay, // 4 — 6–12h
        SevereDelay,      // 5 — 12–24h
        FullCompensation, // 6 — 24h+ or cancelled
        Cancelled         // 7
    }

    struct FlightRecord {
        bytes32 flightId;
        string  flightNumber;
        string  origin;
        string  destination;
        uint256 scheduledDep;
        uint256 actualDep;
        bool    cancelled;
        string  airline;
    }

    mapping(bytes32 => FlightRecord) public flights;
    bytes32[] public flightIds;

    constructor() {
        // Seed all 23 flights in constructor body
        // Use _addFlight() helper
    }

    function _addFlight(
        string memory number_,
        string memory origin_,
        string memory dest_,
        string memory airline_,
        uint256 delayMinutes_,
        bool cancelled_
    ) internal {
        bytes32 id = keccak256(abi.encodePacked(number_));
        flights[id] = FlightRecord({
            flightId:     id,
            flightNumber: number_,
            origin:       origin_,
            destination:  dest_,
            scheduledDep: block.timestamp,
            actualDep:    cancelled_ ? 0 : block.timestamp + (delayMinutes_ * 60),
            cancelled:    cancelled_,
            airline:      airline_
        });
        flightIds.push(id);
    }

    // Returns delay in seconds. Returns type(uint256).max if cancelled.
    function getFlightDelay(bytes32 flightId_) external view returns (uint256 delaySeconds, bool cancelled) {
        FlightRecord memory f = flights[flightId_];
        require(f.scheduledDep != 0, "Flight not found");
        if (f.cancelled) return (type(uint256).max, true);
        if (f.actualDep <= f.scheduledDep) return (0, false);
        return (f.actualDep - f.scheduledDep, false);
    }

    function getDelayCategory(bytes32 flightId_) external view returns (DelayCategory) {
        (uint256 delaySec, bool isCancelled) = this.getFlightDelay(flightId_);
        if (isCancelled) return DelayCategory.Cancelled;
        uint256 h = delaySec / 3600;
        if (h < 2)  return DelayCategory.BelowThreshold;
        if (h < 4)  return DelayCategory.MinorDelay;
        if (h < 6)  return DelayCategory.ModerateDelay;
        if (h < 12) return DelayCategory.SignificantDelay;
        if (h < 24) return DelayCategory.SevereDelay;
        return DelayCategory.FullCompensation;
    }

    function getFlightById(bytes32 flightId_) external view returns (FlightRecord memory) {
        return flights[flightId_];
    }

    function totalFlights() external view returns (uint256) {
        return flightIds.length; // must return 23
    }
}
```

### Tests required for MockFlightOracle.test.js

```javascript
// Write one test per category — 8 tests total:
// 1. On-time flight returns 0 delay
// 2. Below-threshold flight returns delay < 7200 seconds
// 3. Minor delay flight returns delay between 7200–14399 seconds
// 4. Moderate delay returns 14400–21599 seconds
// 5. Significant delay returns 21600–43199 seconds
// 6. Severe delay returns 43200–86399 seconds
// 7. Full compensation returns >= 86400 seconds
// 8. Cancelled flight returns isCancelled = true
// 9. totalFlights() returns exactly 23
```

### Step 2 — Verification

```bash
npx hardhat compile
npx hardhat test contracts/test/MockFlightOracle.test.js   # 9 passing
```

### Phase 2 exit condition

```
PHASE_COMPLETE signal: emit when MockFlightOracle test suite passes 9/9.
Summary must include: contract address on local network, all 23 flight IDs (bytes32).
```

---

## Phase 3 — On-Chain Payout Formula + Policy Tiers

```yaml
phase: 3
name: Payout Formula + Tiers
goal: Upgrade FlightInsurance.sol to support Basic/Premium tiers and compute payout on-chain
files_to_modify:
  - contracts/core/FlightInsurance.sol
files_to_create:
  - contracts/test/PayoutFormula.test.js
success_criteria:
  - PolicyTier enum exists with Basic and Premium values
  - buyPolicy() accepts a tier parameter
  - computePayout() is a pure function returning correct wei amounts
  - All payout formula unit tests pass (14 cases)
  - Existing Phase 1 tests still pass
```

### Changes to FlightInsurance.sol

```solidity
// 1. Add enum
enum PolicyTier { Basic, Premium }

// 2. Update Policy struct
struct Policy {
    address  insured;
    bytes32  flightId;
    uint256  departureTime;
    uint256  premium;
    uint256  payoutAmount;     // computed at buy time
    PolicyStatus status;
    PolicyTier   tier;
    string   ipfsCID;          // optional ticket proof
}

// 3. Update buyPolicy signature
function buyPolicy(
    bytes32  flightId,
    uint256  departureTime,
    PolicyTier tier,
    string calldata ipfsCID
) external payable returns (uint256 policyId)

// 4. Add pure formula functions (copy from Formula section above)
// getTimeMultiplierBps(), getTierMultiplierBps(), computePayout()

// 5. Set payoutAmount at buy time
policy.payoutAmount = computePayout(tier, 0); // 0 delay = max potential; OR store tier and compute at claim
// RECOMMENDED: store tier, compute actual payout at claim time based on real delay
```

### PayoutFormula.test.js — required test cases

```javascript
// Test computePayout(tier, delaySeconds) for all 14 combinations:
// Basic  × 0 delay (below threshold) → 0 ETH
// Basic  × 2h delay  (minor)         → 0.01 * 0.25 * 1.0 = 0.0025 ETH
// Basic  × 4h delay  (moderate)      → 0.01 * 0.50 * 1.0 = 0.005 ETH
// Basic  × 6h delay  (significant)   → 0.01 * 0.75 * 1.0 = 0.0075 ETH
// Basic  × 12h delay (severe)        → 0.01 * 1.00 * 1.0 = 0.01 ETH
// Basic  × 24h delay (full)          → 0.01 * 1.25 * 1.0 = 0.0125 ETH
// Premium × 0 delay                  → 0 ETH
// Premium × 2h delay                 → 0.025 * 0.25 * 2.5 = 0.015625 ETH
// Premium × 4h delay                 → 0.025 * 0.50 * 2.5 = 0.03125 ETH
// Premium × 6h delay                 → 0.025 * 0.75 * 2.5 = 0.046875 ETH
// Premium × 12h delay                → 0.025 * 1.00 * 2.5 = 0.0625 ETH
// Premium × 24h delay                → 0.025 * 1.25 * 2.5 = 0.078125 ETH
// Edge: exactly 2h = minor bracket   → confirms boundary
// Edge: exactly 24h = full bracket   → confirms boundary
```

### Phase 3 exit condition

```
PHASE_COMPLETE signal: emit when all Phase 1 + Phase 3 tests pass (0 failures).
Summary must include: computed payout values for all 14 test cases in ETH.
```

---

## Phase 4 — Auto-Claim (Replace manualPayout)

```yaml
phase: 4
name: Auto-Claim Engine
goal: Remove manualPayout; add fileClaim() that reads MockFlightOracle and releases funds automatically
files_to_modify:
  - contracts/core/FlightInsurance.sol
files_to_create:
  - contracts/test/AutoClaim.test.js
success_criteria:
  - manualPayout() is deleted from the contract
  - fileClaim(policyId) is public and callable by the insured only
  - fileClaim reads delay from MockFlightOracle
  - fileClaim calls computePayout with real delay
  - fileClaim transfers correct ETH to insured
  - fileClaim reverts if delay < 2h (no payout owed)
  - fileClaim reverts if already claimed
  - fileClaim reverts if called before departureTime
  - 10 tests passing in AutoClaim.test.js
```

### fileClaim() implementation guide

```solidity
// Interface to avoid tight coupling
interface IFlightOracle {
    function getFlightDelay(bytes32 flightId) external view
        returns (uint256 delaySeconds, bool cancelled);
}

contract FlightInsurance {

    IFlightOracle public oracle;

    // Set oracle address at construction or via setter (owner-only, one-time)
    constructor(address oracle_) {
        oracle = IFlightOracle(oracle_);
    }

    function fileClaim(uint256 policyId) external nonReentrant {
        Policy storage policy = policies[policyId];

        require(msg.sender == policy.insured,         "Not policy owner");
        require(policy.status == PolicyStatus.Active, "Policy not claimable");
        require(block.timestamp >= policy.departureTime, "Flight not yet departed");

        (uint256 delaySec, bool cancelled) = oracle.getFlightDelay(policy.flightId);

        // Treat cancellation as >= 24h for payout purposes
        uint256 effectiveDelay = cancelled ? 86400 : delaySec;

        uint256 payout = computePayout(policy.tier, effectiveDelay);
        require(payout > 0, "Delay below payout threshold");
        require(address(this).balance >= payout, "Insufficient pool liquidity");

        policy.status = PolicyStatus.Claimed;

        (bool ok,) = policy.insured.call{value: payout}("");
        require(ok, "Payout transfer failed");

        emit ClaimPaid(policyId, policy.insured, payout, effectiveDelay);
    }
}
```

### AutoClaim.test.js — required test cases

```javascript
// 1. Claim on on-time flight → reverts with "Delay below payout threshold"
// 2. Claim on below-threshold flight → reverts
// 3. Claim on minor delay flight → pays 0.0025 ETH (Basic) or 0.015625 ETH (Premium)
// 4. Claim on moderate delay → correct payout
// 5. Claim on significant delay → correct payout
// 6. Claim on severe delay → correct payout
// 7. Claim on full compensation → correct payout
// 8. Claim on cancelled flight → pays as full compensation
// 9. Second claim on same policy → reverts "Policy not claimable"
// 10. Claim before departure time → reverts "Flight not yet departed"
// 11. Claim by non-insured address → reverts "Not policy owner"
```

### Phase 4 exit condition

```
PHASE_COMPLETE signal: emit when all Phase 1 + Phase 3 + Phase 4 tests pass.
Summary must include: gas cost of fileClaim() for each delay category.
```

---

## Phase 5 — Investor Liquidity Pool

```yaml
phase: 5
name: Investor Pool
goal: Replace owner-only depositLiquidity with a permissionless investor pool that tracks shares and distributes yield from premiums
files_to_modify:
  - contracts/core/FlightInsurance.sol
files_to_create:
  - contracts/test/InvestorPool.test.js
success_criteria:
  - Any address can call invest() to deposit ETH and receive pool shares
  - Shares are proportional to ETH deposited at time of investment
  - Platform fee from buyPolicy is split: 80% → pool, 20% → protocol treasury
  - withdraw(shares) burns shares and returns proportional ETH (minus any locked payouts)
  - Investors cannot withdraw locked liquidity (liquidity currently backing active policies)
  - lockedLiquidity tracks total ETH owed to active policies
  - 12 tests passing in InvestorPool.test.js
```

### Pool mechanics

```solidity
// Share price = (totalPoolETH - lockedLiquidity) / totalShares
// New shares on deposit = deposit * totalShares / totalPoolETH (if pool non-empty)
// First depositor gets shares = deposit amount (1 share = 1 wei as base)

uint256 public totalShares;
uint256 public lockedLiquidity;   // sum of payoutAmount for all Active policies
mapping(address => uint256) public shares;

function invest() external payable {
    require(msg.value > 0, "Must send ETH");
    uint256 newShares;
    uint256 poolBalance = address(this).balance - msg.value; // balance before this deposit
    if (totalShares == 0 || poolBalance == 0) {
        newShares = msg.value;
    } else {
        newShares = (msg.value * totalShares) / poolBalance;
    }
    shares[msg.sender] += newShares;
    totalShares += newShares;
    emit Invested(msg.sender, msg.value, newShares);
}

function withdraw(uint256 shareAmount) external nonReentrant {
    require(shares[msg.sender] >= shareAmount, "Insufficient shares");
    uint256 availablePool = address(this).balance - lockedLiquidity;
    uint256 ethOut = (shareAmount * availablePool) / totalShares;
    require(ethOut > 0, "Nothing to withdraw");
    shares[msg.sender] -= shareAmount;
    totalShares -= shareAmount;
    (bool ok,) = msg.sender.call{value: ethOut}("");
    require(ok, "Withdraw failed");
    emit Withdrawn(msg.sender, ethOut, shareAmount);
}

// Call in buyPolicy: lock payout amount
lockedLiquidity += policy.payoutAmount;

// Call in fileClaim after transfer: unlock
lockedLiquidity -= policy.payoutAmount;

// Call in expirePolicy: unlock without paying
lockedLiquidity -= policy.payoutAmount;
```

### Fee split in buyPolicy

```solidity
uint256 constant TREASURY_FEE_BPS = 2000;  // 20% of platform fee to treasury
uint256 constant POOL_FEE_BPS     = 8000;  // 80% stays in pool as yield

// platform fee = premium * 10% (keep existing rate)
uint256 treasuryShare = (platformFee * TREASURY_FEE_BPS) / 10000;
(bool ok,) = treasury.call{value: treasuryShare}("");
require(ok, "Treasury fee failed");
// Remaining 80% stays in contract — it IS the pool yield, no transfer needed
```

### InvestorPool.test.js — required test cases

```javascript
// 1. invest() with ETH increases caller's shares
// 2. Two investors get proportional shares
// 3. Premium from policy purchase increases pool balance
// 4. withdraw() returns correct ETH proportional to shares
// 5. withdraw() fails if shareAmount > balance
// 6. lockedLiquidity increases when policy is bought
// 7. lockedLiquidity decreases after successful claim
// 8. lockedLiquidity decreases after policy expires
// 9. Cannot withdraw more than (poolBalance - lockedLiquidity) allows
// 10. share price increases after premium income (yield)
// 11. Multiple investors withdraw correctly after policy claims
// 12. invest() with 0 ETH reverts
```

### Phase 5 exit condition

```
PHASE_COMPLETE signal: emit when all phases 1–5 tests pass with 0 failures.
Summary must include: total test count, share price before/after a sample premium, locked vs available liquidity after 3 active policies.
```

---

## Events Specification (emit all of these)

```solidity
event PolicyPurchased(
    uint256 indexed policyId,
    address indexed insured,
    bytes32 flightId,
    PolicyTier tier,
    uint256 premium,
    uint256 maxPayout
);

event ClaimFiled(
    uint256 indexed policyId,
    bytes32 flightId,
    uint256 delaySeconds
);

event ClaimPaid(
    uint256 indexed policyId,
    address indexed insured,
    uint256 payoutAmount,
    uint256 delaySeconds
);

event PolicyExpired(
    uint256 indexed policyId
);

event Invested(
    address indexed investor,
    uint256 ethAmount,
    uint256 sharesIssued
);

event Withdrawn(
    address indexed investor,
    uint256 ethAmount,
    uint256 sharesBurned
);
```

---

## Final File Structure (after all phases)

```
contracts/
  core/
    FlightInsurance.sol       ← main contract (modified through all phases)
  oracle/
    MockFlightOracle.sol      ← new in Phase 2
  test/
    FlightInsurance.test.js   ← existing + Phase 3 additions
    MockFlightOracle.test.js  ← new in Phase 2
    PayoutFormula.test.js     ← new in Phase 3
    AutoClaim.test.js         ← new in Phase 4
    InvestorPool.test.js      ← new in Phase 5
scripts/
  deploy.js                   ← update to deploy MockFlightOracle first, pass address to FlightInsurance
hardhat.config.js             ← fixed in Phase 1
package.json                  ← fixed in Phase 1
```

---

## Deploy Script Update (after Phase 5)

```javascript
// scripts/deploy.js
async function main() {
  const [deployer, treasury] = await ethers.getSigners();

  // 1. Deploy oracle first
  const Oracle = await ethers.getContractFactory("MockFlightOracle");
  const oracle = await Oracle.deploy();
  await oracle.waitForDeployment();
  console.log("MockFlightOracle deployed:", await oracle.getAddress());

  // 2. Deploy main contract with oracle + treasury addresses
  const Insurance = await ethers.getContractFactory("FlightInsurance");
  const insurance = await Insurance.deploy(
    await oracle.getAddress(),
    treasury.address
  );
  await insurance.waitForDeployment();
  console.log("FlightInsurance deployed:", await insurance.getAddress());

  // 3. Seed initial liquidity as investor (not owner)
  await insurance.connect(deployer).invest({ value: ethers.parseEther("5.0") });
  console.log("Pool seeded with 5 ETH");
}
```

---

## Constraints for Agent

```yaml
do_not:
  - skip verification steps between phases
  - use floating point arithmetic in Solidity (use basis points)
  - use tx.origin anywhere
  - use transfer() or send() — always use call{value:}("")
  - hardcode msg.sender as owner in new functions
  - add upgradeable proxies — keep it simple for this stage
  - import OpenZeppelin unless already in package.json

must:
  - use nonReentrant on all functions that transfer ETH out
  - emit all events listed in the Events section
  - check-effects-interactions pattern on all state + ETH-transfer functions
  - keep all 23 flight records in MockFlightOracle constructor
  - encode all multipliers in basis points (not floats)
  - run npx hardhat test after every phase before proceeding
```
