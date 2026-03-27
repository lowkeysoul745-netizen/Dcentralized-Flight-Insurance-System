// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// ReentrancyGuard prevents re-entrancy attacks on ETH transfers.
// Ownable restricts admin functions (like manualPayout) to the contract owner.
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title FlightInsurance
 * @notice MVP parametric flight delay insurance contract.
 *         Phase 1: buy a policy, owner triggers payout manually.
 *         Phase 3: manualPayout will be replaced by oracle automation.
 */
contract FlightInsurance is ReentrancyGuard, Ownable {

    // ─── Types ───────────────────────────────────────────────────────────────

    enum PolicyStatus { Active, Claimed, Expired }

    struct Policy {
        uint256 policyId;
        address insured;       // wallet that bought the policy
        string  flightId;      // e.g. "AA123"
        uint256 flightDate;    // UNIX timestamp of scheduled departure
        uint256 premium;       // ETH paid by user (wei)
        uint256 payoutAmount;  // ETH claimable on delay (wei)
        PolicyStatus status;
        string  ipfsCid;       // Phase 4: ticket proof stored on IPFS
    }

    // ─── State ────────────────────────────────────────────────────────────────

    uint256 public nextPolicyId;
    uint256 public constant MIN_PREMIUM = 0.001 ether;
    uint256 public constant PAYOUT_MULTIPLIER = 5; // payout = premium × 5
    uint256 public platformFeePercent = 10;        // 10% of premium goes to owner

    // policyId → Policy
    mapping(uint256 => Policy) public policies;

    // insured address → list of their policy IDs
    mapping(address => uint256[]) public userPolicies;

    // ─── Events ───────────────────────────────────────────────────────────────

    event PolicyPurchased(
        uint256 indexed policyId,
        address indexed insured,
        string flightId,
        uint256 premium,
        uint256 payoutAmount
    );

    event PayoutExecuted(
        uint256 indexed policyId,
        address indexed insured,
        uint256 amount
    );

    event FundsDeposited(address indexed sender, uint256 amount);

    // ─── Constructor ──────────────────────────────────────────────────────────

    // Ownable(msg.sender) sets the deployer as the initial owner.
    constructor() Ownable(msg.sender) {}

    // ─── Core Functions ───────────────────────────────────────────────────────

    /**
     * @notice Purchase a flight delay insurance policy.
     * @param _flightId   IATA flight code, e.g. "AA123"
     * @param _flightDate UNIX timestamp of scheduled departure
     * @param _ipfsCid    IPFS CID of the uploaded ticket (empty string in MVP)
     *
     * The user sends ETH as the premium. The payout is automatically calculated
     * as premium × PAYOUT_MULTIPLIER. The contract must hold enough ETH to
     * cover payouts — liquidity pool (Phase 2) will handle this properly.
     */
    function buyPolicy(
        string calldata _flightId,
        uint256 _flightDate,
        string calldata _ipfsCid
    ) external payable nonReentrant {
        // --- Input Validation ---
        require(msg.value >= MIN_PREMIUM, "Premium too low");
        require(bytes(_flightId).length > 0, "Flight ID required");
        require(_flightDate > block.timestamp, "Flight date must be in future");

        uint256 payout = msg.value * PAYOUT_MULTIPLIER;

        // In MVP we do a simple solvency check: contract balance after receiving
        // premium must be enough to cover this payout.
        // Phase 2 will replace this with a proper liquidity pool check.
        require(
            address(this).balance >= payout,
            "Insufficient pool liquidity"
        );

        uint256 policyId = nextPolicyId++;

        policies[policyId] = Policy({
            policyId:     policyId,
            insured:      msg.sender,
            flightId:     _flightId,
            flightDate:   _flightDate,
            premium:      msg.value,
            payoutAmount: payout,
            status:       PolicyStatus.Active,
            ipfsCid:      _ipfsCid
        });

        userPolicies[msg.sender].push(policyId);

        // Collect platform fee
        uint256 fee = (msg.value * platformFeePercent) / 100;
        if (fee > 0) {
            (bool sent, ) = owner().call{value: fee}("");
            require(sent, "Fee transfer failed");
        }

        emit PolicyPurchased(policyId, msg.sender, _flightId, msg.value, payout);
    }

    /**
     * @notice Admin triggers a payout for a verified delay.
     * @dev Phase 3 will make this automatic via Chainlink oracle.
     *      Only the contract owner can call this.
     * @param _policyId The ID of the policy to pay out.
     */
    function manualPayout(uint256 _policyId)
        external
        onlyOwner
        nonReentrant
    {
        Policy storage policy = policies[_policyId];

        require(policy.insured != address(0), "Policy does not exist");
        require(policy.status == PolicyStatus.Active, "Policy not active");
        require(
            address(this).balance >= policy.payoutAmount,
            "Insufficient balance for payout"
        );

        // Update state BEFORE transfer (Checks-Effects-Interactions pattern)
        policy.status = PolicyStatus.Claimed;

        (bool sent, ) = policy.insured.call{value: policy.payoutAmount}("");
        require(sent, "Payout transfer failed");

        emit PayoutExecuted(_policyId, policy.insured, policy.payoutAmount);
    }

    // ─── View Functions ───────────────────────────────────────────────────────

    /// @notice Get a policy by ID.
    function getPolicy(uint256 _policyId)
        external view
        returns (Policy memory)
    {
        require(policies[_policyId].insured != address(0), "Not found");
        return policies[_policyId];
    }

    /// @notice Get all policy IDs belonging to a user.
    function getUserPolicies(address _user)
        external view
        returns (uint256[] memory)
    {
        return userPolicies[_user];
    }

    /// @notice Contract ETH balance (the pool in MVP).
    function poolBalance() external view returns (uint256) {
        return address(this).balance;
    }

    // ─── Admin ────────────────────────────────────────────────────────────────

    /// @notice Owner deposits ETH to fund the liquidity pool.
    function depositLiquidity() external payable onlyOwner {
        require(msg.value > 0, "Must send ETH");
        emit FundsDeposited(msg.sender, msg.value);
    }

    /// @notice Update platform fee (capped at 20%).
    function setPlatformFee(uint256 _percent) external onlyOwner {
        require(_percent <= 20, "Fee too high");
        platformFeePercent = _percent;
    }

    // Allow contract to receive plain ETH transfers.
    receive() external payable {}
}