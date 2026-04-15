// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IFlightOracle {
    function getFlightDelay(bytes32 flightId)
        external
        view
        returns (uint256 delaySeconds, bool cancelled);
}

/**
 * @title FlightInsurance
 * @notice Parametric flight delay insurance with a pooled-liquidity model.
 */
contract FlightInsurance is ReentrancyGuard, Ownable {
    enum PolicyStatus {
        Active,
        Claimed,
        Expired
    }

    enum PolicyTier {
        Basic,
        Premium
    }

    struct Policy {
        uint256 policyId;
        address insured;
        bytes32 flightId;
        uint256 departureTime;
        uint256 premium;
        uint256 payoutAmount;
        PolicyStatus status;
        PolicyTier tier;
        string ipfsCid;
    }

    uint256 public constant BASIS = 10_000;
    uint256 public constant BASIC_PREMIUM = 0.01 ether;
    uint256 public constant PREMIUM_PREMIUM = 0.025 ether;
    uint256 public constant BASIC_BASE_COVERAGE = 0.01 ether;
    uint256 public constant PREMIUM_BASE_COVERAGE = 0.025 ether;
    uint256 public constant TREASURY_FEE_BPS = 2000;
    uint256 public constant POOL_FEE_BPS = 8000;
    uint256 public constant EXPIRY_WINDOW = 30 days;
    uint256 public constant DEMO_CLAIM_DELAY = 10 seconds;

    uint256 public nextPolicyId;
    uint256 public platformFeePercent = 10;
    uint256 public totalShares;
    uint256 public lockedLiquidity;

    IFlightOracle public oracle;
    address public treasury;

    mapping(uint256 => Policy) public policies;
    mapping(address => uint256[]) public userPolicies;
    mapping(address => uint256) public shares;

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

    event PolicyExpired(uint256 indexed policyId);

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

    constructor(address oracle_, address treasury_) Ownable(msg.sender) {
        require(oracle_ != address(0), "Oracle required");
        require(treasury_ != address(0), "Treasury required");
        oracle = IFlightOracle(oracle_);
        treasury = treasury_;
    }

    function buyPolicy(
        bytes32 _flightId,
        PolicyTier _tier,
        string calldata _ipfsCid
    ) external payable nonReentrant {
        require(_flightId != bytes32(0), "Flight ID required");
        require(msg.value == getRequiredPremium(_tier), "Incorrect premium");

        uint256 payout = getMaxPayout(_tier);
        uint256 departureTime = block.timestamp + DEMO_CLAIM_DELAY;
        uint256 platformFee = (msg.value * platformFeePercent) / 100;
        uint256 treasuryShare = (platformFee * TREASURY_FEE_BPS) / BASIS;

        if (treasuryShare > 0) {
            (bool sent, ) = treasury.call{value: treasuryShare}("");
            require(sent, "Treasury fee failed");
        }

        require(availableLiquidity() >= payout, "Insufficient pool liquidity");

        uint256 policyId = nextPolicyId++;
        policies[policyId] = Policy({
            policyId: policyId,
            insured: msg.sender,
            flightId: _flightId,
            departureTime: departureTime,
            premium: msg.value,
            payoutAmount: payout,
            status: PolicyStatus.Active,
            tier: _tier,
            ipfsCid: _ipfsCid
        });

        userPolicies[msg.sender].push(policyId);
        lockedLiquidity += payout;

        emit PolicyPurchased(
            policyId,
            msg.sender,
            _flightId,
            _tier,
            msg.value,
            payout
        );
    }

    function invest() external payable {
        require(msg.value > 0, "Must send ETH");

        uint256 availablePoolBefore = (address(this).balance - msg.value) -
            lockedLiquidity;
        uint256 newShares;

        if (totalShares == 0 || availablePoolBefore == 0) {
            newShares = msg.value;
        } else {
            newShares = (msg.value * totalShares) / availablePoolBefore;
        }

        shares[msg.sender] += newShares;
        totalShares += newShares;

        emit Invested(msg.sender, msg.value, newShares);
    }

    function withdraw(uint256 shareAmount) external nonReentrant {
        require(shares[msg.sender] >= shareAmount, "Insufficient shares");
        require(
            totalShares > shareAmount || lockedLiquidity == 0,
            "Locked liquidity remains"
        );

        uint256 availablePool = availableLiquidity();
        uint256 ethOut = (shareAmount * availablePool) / totalShares;
        require(ethOut > 0, "Nothing to withdraw");

        shares[msg.sender] -= shareAmount;
        totalShares -= shareAmount;

        (bool sent, ) = msg.sender.call{value: ethOut}("");
        require(sent, "Withdraw failed");

        emit Withdrawn(msg.sender, ethOut, shareAmount);
    }

    function fileClaim(uint256 _policyId) external nonReentrant {
        Policy storage policy = policies[_policyId];

        require(policy.insured != address(0), "Policy does not exist");
        require(msg.sender == policy.insured, "Not policy owner");
        require(policy.status == PolicyStatus.Active, "Policy not claimable");
        require(block.timestamp >= policy.departureTime, "Flight not yet departed");

        (uint256 delaySeconds, bool cancelled) = oracle.getFlightDelay(
            policy.flightId
        );

        uint256 effectiveDelay = cancelled ? 24 hours : delaySeconds;
        uint256 payout = computePayout(policy.tier, effectiveDelay);

        emit ClaimFiled(_policyId, policy.flightId, effectiveDelay);

        require(payout > 0, "Delay below payout threshold");
        require(address(this).balance >= payout, "Insufficient pool liquidity");

        policy.status = PolicyStatus.Claimed;
        lockedLiquidity -= policy.payoutAmount;

        (bool sent, ) = policy.insured.call{value: payout}("");
        require(sent, "Payout transfer failed");

        emit ClaimPaid(_policyId, policy.insured, payout, effectiveDelay);
    }

    function expirePolicy(uint256 _policyId) external {
        Policy storage policy = policies[_policyId];

        require(policy.insured != address(0), "Policy does not exist");
        require(policy.status == PolicyStatus.Active, "Not active");
        require(
            block.timestamp > policy.departureTime + EXPIRY_WINDOW,
            "Not expired yet"
        );

        policy.status = PolicyStatus.Expired;
        lockedLiquidity -= policy.payoutAmount;

        emit PolicyExpired(_policyId);
    }

    function getPolicy(uint256 _policyId)
        external
        view
        returns (Policy memory)
    {
        require(policies[_policyId].insured != address(0), "Not found");
        return policies[_policyId];
    }

    function getUserPolicies(address _user)
        external
        view
        returns (uint256[] memory)
    {
        return userPolicies[_user];
    }

    function poolBalance() external view returns (uint256) {
        return address(this).balance;
    }

    function availableLiquidity() public view returns (uint256) {
        return address(this).balance - lockedLiquidity;
    }

    function getTimeMultiplierBps(uint256 delaySeconds)
        public
        pure
        returns (uint256)
    {
        uint256 hoursDelayed = delaySeconds / 3600;
        if (hoursDelayed < 2) return 0;
        if (hoursDelayed < 4) return 2500;
        if (hoursDelayed < 6) return 5000;
        if (hoursDelayed < 12) return 7500;
        if (hoursDelayed < 24) return 10000;
        return 12500;
    }

    function getTierMultiplierBps(PolicyTier tier)
        public
        pure
        returns (uint256)
    {
        if (tier == PolicyTier.Premium) {
            return 25000;
        }
        return 10000;
    }

    function getBaseCoverage(PolicyTier tier)
        public
        pure
        returns (uint256)
    {
        if (tier == PolicyTier.Premium) {
            return PREMIUM_BASE_COVERAGE;
        }
        return BASIC_BASE_COVERAGE;
    }

    function getRequiredPremium(PolicyTier tier)
        public
        pure
        returns (uint256)
    {
        if (tier == PolicyTier.Premium) {
            return PREMIUM_PREMIUM;
        }
        return BASIC_PREMIUM;
    }

    function computePayout(PolicyTier tier, uint256 delaySeconds)
        public
        pure
        returns (uint256)
    {
        uint256 base = getBaseCoverage(tier);
        uint256 timeMultiplier = getTimeMultiplierBps(delaySeconds);
        uint256 tierMultiplier = getTierMultiplierBps(tier);
        return (base * timeMultiplier * tierMultiplier) / (BASIS * BASIS);
    }

    function getMaxPayout(PolicyTier tier)
        public
        pure
        returns (uint256)
    {
        return computePayout(tier, 24 hours);
    }

    function setPlatformFee(uint256 _percent) external onlyOwner {
        require(_percent <= 20, "Fee too high");
        platformFeePercent = _percent;
    }

    receive() external payable {}
}
