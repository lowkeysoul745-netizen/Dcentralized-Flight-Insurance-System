# Decentralized Insurance Claim System

This project is a local demo dApp for parametric flight delay insurance.

Users can:
- buy a flight insurance policy
- invest liquidity into the insurance pool
- file a claim after the short demo waiting period

The payout result is based on fixed mock delay data from the oracle, so the demo is predictable.

## Project Overview

This project has 3 main parts:

1. Smart contract
- `contracts/core/FlightInsurance.sol`
- Handles policy purchase, pool investment, withdrawals, claim filing, and payout calculation

2. Mock oracle
- `contracts/Oracle/MockFlightOracle.sol`
- Stores demo flight data such as airline, route, delay, and cancelled status
- Delay outcomes are fixed for demo purposes

3. Frontend
- `frontend/index.html`
- `frontend/app.js`
- `frontend/styles.css`
- Plain HTML/CSS/JS app using `ethers`

## Demo Logic

This project is currently designed for a local demo.

Important behavior:
- Claim unlock time is set when the user buys the policy
- A policy becomes claimable `10 seconds` after purchase
- Delay outcome still comes from the mock oracle
- Premium is fixed by tier

Current fixed premiums:
- `Basic`: `0.01 ETH`
- `Premium`: `0.025 ETH`

Current max payouts:
- `Basic`: `0.0125 ETH`
- `Premium`: `0.078125 ETH`

## How Payout Works

The contract calculates payout using:

```text
payout = base coverage × time multiplier × tier multiplier / (10000 × 10000)
```

Notes:
- Delay is handled in `seconds` inside the contract
- That is correct because Solidity time and `block.timestamp` use seconds
- The frontend can display values in minutes for readability

## Tech Stack

- Solidity
- Hardhat
- Ethers v6
- OpenZeppelin
- MetaMask
- Plain frontend with Node static server

## Folder Structure

```text
contracts/
  core/FlightInsurance.sol
  Oracle/MockFlightOracle.sol
  scripts/deploy.js
  test/

frontend/
  index.html
  app.js
  styles.css
  server.js
```

## Prerequisites

Install:
- Node.js
- MetaMask browser extension

## How To Run

Use 3 terminals.

Important for Windows PowerShell:
- Use `npx.cmd` instead of `npx`
- Use `node` directly for the frontend server

### 1. Start local blockchain

Open Terminal 1:

```powershell
cd "C:\Users\hp\OneDrive\Desktop\Projects\Decentralized_Insurance_Claim_System"
npx.cmd hardhat node
```

Keep this terminal running.

### 2. Deploy contracts

Open Terminal 2:

```powershell
cd "C:\Users\hp\OneDrive\Desktop\Projects\Decentralized_Insurance_Claim_System"
npx.cmd hardhat run contracts\scripts\deploy.js --network localhost
```

This will:
- deploy the mock oracle
- deploy the insurance contract
- seed the pool with `5 ETH`
- write `frontend/deployment.local.json`

### 3. Start frontend

Open Terminal 3:

```powershell
cd "C:\Users\hp\OneDrive\Desktop\Projects\Decentralized_Insurance_Claim_System"
node frontend\server.js
```

Then open:

```text
http://127.0.0.1:3000
```

## MetaMask Setup

Add a local network in MetaMask:

- Network name: `Hardhat Local`
- RPC URL: `http://127.0.0.1:8545`
- Chain ID: `31337`
- Currency symbol: `ETH`

Import this Hardhat demo account because the frontend is locked to it:

- Address: `0xdD2FD4581271e230360230F9337D5c0430Bf44C0`
- Private key: `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80`

Then switch MetaMask to:
- the imported account above
- network `31337`

## How To Use The App

After opening the frontend:

1. Click `Connect MetaMask`
2. Click `Load Latest Deployment`
3. If needed, click `Save And Load`

Now you can:
- invest in the pool
- buy `Basic` or `Premium` coverage
- wait `10 seconds`
- file a claim

## Demo Flow

Recommended live demo:

1. Start node
2. Deploy contracts
3. Start frontend
4. Connect MetaMask
5. Load latest deployment
6. Invest if you want to show pool participation
7. Buy a policy for a demo flight
8. Wait `10 seconds`
9. File claim
10. Show policy status update and payout

## Testing

Run tests with:

```powershell
cd "C:\Users\hp\OneDrive\Desktop\Projects\Decentralized_Insurance_Claim_System"
npx.cmd hardhat test
```

## Important Notes

- If you restart `hardhat node`, you must deploy again
- The frontend stores the contract address in local storage
- If the UI looks stale, use `Clear` and then `Load Latest Deployment`
- The oracle delay data is fixed for demo predictability
- Claim unlock timing is purchase-based, not deploy-time based

## Current Limitation

There is a local environment issue on this machine where Hardhat recompilation may fail with:

```text
HH505: A native version of solc failed to run
```

If that happens:
- clean and retry
- redeploy after the compiler issue is resolved

## Scripts

Available commands:

```powershell
npx.cmd hardhat node
npx.cmd hardhat run contracts\scripts\deploy.js --network localhost
npx.cmd hardhat test
node frontend\server.js
```

## Summary

This is a local demonstration of:
- pooled flight insurance
- fixed mock oracle delays
- fixed tier premiums
- fast claim flow for presentations

For production-style behavior, ticket-price-based pricing and a real oracle would be the next logical improvements.
