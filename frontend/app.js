const CONTRACT_STORAGE_KEY = "flight-insurance.contract-address";
const LOCAL_CHAIN_ID = 31337n;
const LOCAL_CHAIN_HEX = "0x7a69";
const REQUIRED_WALLET = "0xdD2FD4581271e230360230F9337D5c0430Bf44C0";
const STATUS_LABELS = ["Active", "Claimed", "Expired"];
const TIER_LABELS = ["Basic", "Premium"];
const TIER_PREMIUMS = ["0.01", "0.025"];
const FLIGHTS = [
  "AI202", "6E441", "SG101", "UK835", "IX302",
  "AI505", "6E881", "SG220",
  "UK501", "AI314", "6E992",
  "SG777", "AI890", "UK109",
  "6E123", "AI671", "SG350",
  "UK888", "AI112", "6E007",
  "SG999", "AI404", "6E000"
];

const state = {
  provider: null,
  signer: null,
  userAddress: null,
  insurance: null,
  oracle: null,
  insuranceAbi: null,
  oracleAbi: null,
  insuranceAddress: localStorage.getItem(CONTRACT_STORAGE_KEY) || "",
};

const el = {};

document.addEventListener("DOMContentLoaded", async () => {
  bindElements();
  await bootstrapUi();
});

function bindElements() {
  [
    "walletStatus",
    "networkStatus",
    "connectButton",
    "refreshAllButton",
    "configForm",
    "contractAddress",
    "loadLatestButton",
    "clearConfigButton",
    "insuranceAddressView",
    "oracleAddressView",
    "treasuryAddressView",
    "poolBalance",
    "availableLiquidity",
    "lockedLiquidity",
    "totalShares",
    "buyPolicyForm",
    "flightSelect",
    "tierSelect",
    "premiumInput",
    "ipfsCidInput",
    "flightMeta",
    "claimForm",
    "claimPolicyId",
    "investForm",
    "investAmount",
    "withdrawForm",
    "withdrawShares",
    "userShares",
    "userPolicyCount",
    "policyRows",
    "activityLog",
  ].forEach((id) => {
    el[id] = document.getElementById(id);
  });
}

async function bootstrapUi() {
  el.contractAddress.value = state.insuranceAddress;
  renderFlightOptions();
  syncPremiumInput();
  attachEvents();
  setAddressViews();
  syncActionState();
  logMessage("Frontend loaded. Connect MetaMask and enter the deployed insurance contract address.");
  await maybeBootConnection();
}

function attachEvents() {
  el.connectButton.addEventListener("click", () => connectWallet(true, true));
  el.refreshAllButton.addEventListener("click", refreshDashboard);
  el.configForm.addEventListener("submit", handleContractSave);
  el.loadLatestButton.addEventListener("click", loadLatestDeployment);
  el.clearConfigButton.addEventListener("click", clearContractAddress);
  el.buyPolicyForm.addEventListener("submit", handleBuyPolicy);
  el.claimForm.addEventListener("submit", handleFileClaim);
  el.investForm.addEventListener("submit", handleInvest);
  el.withdrawForm.addEventListener("submit", handleWithdraw);
  el.flightSelect.addEventListener("change", refreshFlightMeta);
  el.tierSelect.addEventListener("change", syncPremiumInput);

  if (window.ethereum) {
    window.ethereum.on("accountsChanged", () => window.location.reload());
    window.ethereum.on("chainChanged", () => window.location.reload());
  }
}

async function maybeBootConnection() {
  if (!window.ethereum) {
    logMessage("MetaMask not detected. Install it to transact.", "error");
    return;
  }

  const accounts = await window.ethereum.request({ method: "eth_accounts" });
  const hasRequiredWallet = accounts.some(
    (account) => account.toLowerCase() === REQUIRED_WALLET.toLowerCase()
  );

  if (hasRequiredWallet) {
    await connectWallet(true, false);
  } else {
    logMessage(
      `Click Connect MetaMask and select ${REQUIRED_WALLET} to continue.`
    );
  }
}

async function connectWallet(loadSavedContract = false, forcePrompt = true) {
  try {
    if (!window.ethereum) {
      throw new Error("MetaMask is required.");
    }

    await ensureAbisLoaded();

    state.provider = new ethers.BrowserProvider(window.ethereum);

    if (forcePrompt) {
      await window.ethereum.request({
        method: "wallet_requestPermissions",
        params: [{ eth_accounts: {} }],
      });
    }

    await state.provider.send("eth_requestAccounts", []);
    state.signer = await state.provider.getSigner();
    state.userAddress = await state.signer.getAddress();

    if (state.userAddress.toLowerCase() !== REQUIRED_WALLET.toLowerCase()) {
      state.signer = null;
      state.insurance = null;
      state.oracle = null;
      resetDashboard();
      throw new Error(
        `Wrong wallet selected. Please switch MetaMask account to ${REQUIRED_WALLET}.`
      );
    }

    const network = await state.provider.getNetwork();
    el.walletStatus.textContent = shortenAddress(state.userAddress);
    el.networkStatus.textContent = `${network.name} (${network.chainId})`;

    if (!(await ensureExpectedNetwork(network))) {
      syncActionState();
      return;
    }

    if (loadSavedContract && state.insuranceAddress) {
      await attachContracts();
      await refreshDashboard();
      syncActionState();
    } else {
      logMessage("Wallet connected. Enter the deployed insurance contract address next.");
      syncActionState();
    }
  } catch (error) {
    syncActionState();
    if (error?.code === 4001) {
      logMessage("MetaMask connection request was rejected.", "error");
      return;
    }
    logMessage(normalizeError(error), "error");
  }
}

async function ensureExpectedNetwork(network) {
  if (network.chainId === LOCAL_CHAIN_ID) {
    return true;
  }

  logMessage(
    `Wrong network: connected to chain ${network.chainId}. Switch MetaMask to Localhost 31337.`,
    "error"
  );

  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: LOCAL_CHAIN_HEX }],
    });
    logMessage("Requested network switch to Localhost 31337.");
  } catch (switchError) {
    if (switchError?.code === 4902) {
      try {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: LOCAL_CHAIN_HEX,
              chainName: "Hardhat Local",
              nativeCurrency: {
                name: "ETH",
                symbol: "ETH",
                decimals: 18,
              },
              rpcUrls: ["http://127.0.0.1:8545"],
            },
          ],
        });
        logMessage("Added Localhost 31337 network to MetaMask.");
      } catch (addError) {
        logMessage(normalizeError(addError), "error");
      }
    } else {
      logMessage(normalizeError(switchError), "error");
    }
  }

  return false;
}

async function ensureAbisLoaded() {
  if (state.insuranceAbi && state.oracleAbi) {
    return;
  }

  const [insuranceArtifact, oracleArtifact] = await Promise.all([
    fetchJson("/artifacts/contracts/core/FlightInsurance.sol/FlightInsurance.json"),
    fetchJson("/artifacts/contracts/Oracle/MockFlightOracle.sol/MockFlightOracle.json"),
  ]);

  state.insuranceAbi = insuranceArtifact.abi;
  state.oracleAbi = oracleArtifact.abi;
}

async function fetchJson(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`Failed to load ${path}`);
  }
  return response.json();
}

async function handleContractSave(event) {
  event.preventDefault();
  const address = el.contractAddress.value.trim();

  if (!ethers.isAddress(address)) {
    logMessage("Enter a valid EVM contract address.", "error");
    return;
  }

  state.insuranceAddress = address;
  localStorage.setItem(CONTRACT_STORAGE_KEY, address);
  setAddressViews();

  if (!state.signer) {
    syncActionState();
    logMessage("Address saved. Connect MetaMask to load the dashboard.");
    return;
  }

  try {
    await attachContracts();
    await refreshDashboard();
    syncActionState();
    logMessage("Contract loaded successfully.", "success");
  } catch (error) {
    syncActionState();
    logMessage(normalizeError(error), "error");
  }
}

async function loadLatestDeployment() {
  try {
    const deployment = await fetchJson("/frontend/deployment.local.json");

    if (!deployment?.insurance || !ethers.isAddress(deployment.insurance)) {
      throw new Error("No valid frontend deployment file found.");
    }

    state.insuranceAddress = deployment.insurance;
    localStorage.setItem(CONTRACT_STORAGE_KEY, deployment.insurance);
    el.contractAddress.value = deployment.insurance;
    setAddressViews({
      insurance: deployment.insurance,
      oracle: deployment.oracle || "-",
      treasury: deployment.treasury || "-",
    });

    if (!state.signer) {
      logMessage("Latest deployment loaded. Connect MetaMask, then click Save And Load.");
      syncActionState();
      return;
    }

    await attachContracts();
    await refreshDashboard();
    syncActionState();
    logMessage("Latest deployment loaded successfully.", "success");
  } catch (error) {
    logMessage(normalizeError(error), "error");
  }
}

function clearContractAddress() {
  localStorage.removeItem(CONTRACT_STORAGE_KEY);
  state.insuranceAddress = "";
  state.insurance = null;
  state.oracle = null;
  el.contractAddress.value = "";
  setAddressViews();
  resetDashboard();
  syncActionState();
  logMessage("Saved contract address cleared.");
}

async function attachContracts() {
  await ensureAbisLoaded();

  const code = await state.provider.getCode(state.insuranceAddress);
  if (!code || code === "0x") {
    throw new Error(
      "No contract code found at this address on the current network. Check MetaMask network and contract address."
    );
  }

  state.insurance = new ethers.Contract(
    state.insuranceAddress,
    state.insuranceAbi,
    state.signer
  );

  let oracleAddress;
  try {
    oracleAddress = await state.insurance.oracle();
  } catch (error) {
    throw new Error(
      "Connected address is not a compatible FlightInsurance contract (oracle() read failed)."
    );
  }

  if (!ethers.isAddress(oracleAddress) || oracleAddress === ethers.ZeroAddress) {
    throw new Error("Invalid oracle address returned by insurance contract.");
  }

  state.oracle = new ethers.Contract(oracleAddress, state.oracleAbi, state.signer);

  setAddressViews({
    insurance: state.insuranceAddress,
    oracle: oracleAddress,
    treasury: await state.insurance.treasury(),
  });
}

async function refreshDashboard() {
  try {
    if (!state.insurance || !state.oracle || !state.signer) {
      return;
    }

    await Promise.all([
      refreshPoolStats(),
      refreshUserPosition(),
      refreshFlightMeta(),
    ]);
  } catch (error) {
    logMessage(normalizeError(error), "error");
  }
}

async function refreshPoolStats() {
  const [poolBalance, availableLiquidity, lockedLiquidity, totalShares] =
    await Promise.all([
      state.insurance.poolBalance(),
      state.insurance.availableLiquidity(),
      state.insurance.lockedLiquidity(),
      state.insurance.totalShares(),
    ]);

  el.poolBalance.textContent = formatEth(poolBalance);
  el.availableLiquidity.textContent = formatEth(availableLiquidity);
  el.lockedLiquidity.textContent = formatEth(lockedLiquidity);
  el.totalShares.textContent = totalShares.toString();
}

async function refreshUserPosition() {
  const [userAddress, shares, policyIds] = await Promise.all([
    state.signer.getAddress(),
    state.insurance.shares(await state.signer.getAddress()),
    state.insurance.getUserPolicies(await state.signer.getAddress()),
  ]);

  state.userAddress = userAddress;
  el.userShares.textContent = shares.toString();
  el.userPolicyCount.textContent = policyIds.length.toString();

  if (policyIds.length === 0) {
    el.policyRows.innerHTML =
      '<tr><td colspan="6" class="muted">No policies found for this wallet yet.</td></tr>';
    return;
  }

  const policies = await Promise.all(
    policyIds.map(async (policyId) => ({
      id: policyId,
      policy: await state.insurance.getPolicy(policyId),
    }))
  );

  el.policyRows.innerHTML = policies
    .map(({ id, policy }) => {
      const flightNumber = resolveFlightNumber(policy.flightId);
      return `
        <tr>
          <td>${id}</td>
          <td>${flightNumber}</td>
          <td>${TIER_LABELS[Number(policy.tier)]}</td>
          <td>${formatTimestamp(policy.departureTime)}</td>
          <td>${STATUS_LABELS[Number(policy.status)]}</td>
          <td>${formatEth(policy.payoutAmount)}</td>
        </tr>
      `;
    })
    .join("");
}

async function refreshFlightMeta() {
  if (!state.oracle) {
    el.flightMeta.textContent = "Load a contract to inspect selected flight data.";
    return;
  }

  try {
    const flightNumber = el.flightSelect.value;
    const flightId = getFlightId(flightNumber);
    const [flight, delayInfo, category] = await Promise.all([
      state.oracle.getFlightById(flightId),
      state.oracle.getFlightDelay(flightId),
      state.oracle.getDelayCategory(flightId),
    ]);

    const [delaySeconds, cancelled] = delayInfo;
    const delayText = cancelled
      ? "Cancelled"
      : `${Number(delaySeconds / 60n)} minutes mock delay`;

    el.flightMeta.textContent = [
      `${flight.airline} ${flight.flightNumber}`,
      `${flight.origin} -> ${flight.destination}`,
      `Category ${category.toString()}`,
      delayText,
      "Claim unlocks 10 seconds after purchase",
    ].join(" • ");
  } catch (error) {
    el.flightMeta.textContent = normalizeError(error);
  }
}

async function handleBuyPolicy(event) {
  event.preventDefault();
  await withPendingButton(event.submitter, async () => {
    if (!state.oracle) {
      throw new Error("Load the insurance contract first.");
    }

    const flightNumber = el.flightSelect.value;
    const flightId = getFlightId(flightNumber);
    const tier = Number(el.tierSelect.value);
    const ipfsCid = el.ipfsCidInput.value.trim();
    const premium = TIER_PREMIUMS[tier] || TIER_PREMIUMS[0];
    const tx = await state.insurance.buyPolicy(
      flightId,
      tier,
      ipfsCid,
      { value: ethers.parseEther(premium || "0") }
    );

    logMessage(`Buy policy submitted: ${tx.hash}`);
    await tx.wait();
    logMessage(`Policy purchased for ${flightNumber}.`, "success");
    await refreshDashboard();
  });
}

async function handleFileClaim(event) {
  event.preventDefault();
  await withPendingButton(event.submitter, async () => {
    if (!state.insurance) {
      throw new Error("Load the insurance contract first.");
    }

    const policyId = BigInt(el.claimPolicyId.value);
    const tx = await state.insurance.fileClaim(policyId);
    logMessage(`Claim submitted: ${tx.hash}`);
    await tx.wait();
    logMessage(`Claim completed for policy ${policyId}.`, "success");
    await refreshDashboard();
  });
}

async function handleInvest(event) {
  event.preventDefault();
  await withPendingButton(event.submitter, async () => {
    if (!state.insurance) {
      throw new Error("Load the insurance contract first.");
    }

    const amount = el.investAmount.value.trim();
    const tx = await state.insurance.invest({
      value: ethers.parseEther(amount || "0"),
    });
    logMessage(`Investment submitted: ${tx.hash}`);
    await tx.wait();
    logMessage(`Invested ${amount} ETH into the pool.`, "success");
    await refreshDashboard();
  });
}

async function handleWithdraw(event) {
  event.preventDefault();
  await withPendingButton(event.submitter, async () => {
    if (!state.insurance) {
      throw new Error("Load the insurance contract first.");
    }

    const shareAmount = BigInt(el.withdrawShares.value.trim());
    const tx = await state.insurance.withdraw(shareAmount);
    logMessage(`Withdrawal submitted: ${tx.hash}`);
    await tx.wait();
    logMessage(`Withdrew ${shareAmount.toString()} shares.`, "success");
    await refreshDashboard();
  });
}

async function withPendingButton(button, task) {
  if (!state.insurance || !state.signer) {
    logMessage("Connect the wallet and load the insurance contract first.", "error");
    return;
  }

  if (!button) {
    button = document.activeElement;
  }

  const originalText = button?.textContent;

  try {
    if (button) {
      button.disabled = true;
      button.textContent = "Processing...";
    }
    await task();
  } catch (error) {
    logMessage(normalizeError(error), "error");
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }
  }
}

function renderFlightOptions() {
  el.flightSelect.innerHTML = FLIGHTS.map(
    (flight) => `<option value="${flight}">${flight}</option>`
  ).join("");
}

function syncPremiumInput() {
  const tier = Number(el.tierSelect?.value || 0);
  if (el.premiumInput) {
    el.premiumInput.value = TIER_PREMIUMS[tier] || TIER_PREMIUMS[0];
  }
}

function setAddressViews(addresses = {}) {
  el.insuranceAddressView.textContent = addresses.insurance || state.insuranceAddress || "-";
  el.oracleAddressView.textContent = addresses.oracle || "-";
  el.treasuryAddressView.textContent = addresses.treasury || "-";
}

function resetDashboard() {
  el.poolBalance.textContent = "-";
  el.availableLiquidity.textContent = "-";
  el.lockedLiquidity.textContent = "-";
  el.totalShares.textContent = "-";
  el.userShares.textContent = "-";
  el.userPolicyCount.textContent = "-";
  el.policyRows.innerHTML =
    '<tr><td colspan="6" class="muted">Connect wallet and load a contract.</td></tr>';
  el.flightMeta.textContent = "Select a flight to load its departure time.";
}

function isReadyForTransactions() {
  return Boolean(state.signer && state.insurance && state.oracle);
}

function syncActionState() {
  const disabled = !isReadyForTransactions();
  [
    ...el.buyPolicyForm.querySelectorAll("button, input, select"),
    ...el.claimForm.querySelectorAll("button, input"),
    ...el.investForm.querySelectorAll("button, input"),
    ...el.withdrawForm.querySelectorAll("button, input"),
    el.refreshAllButton,
  ].forEach((node) => {
    if (node) {
      node.disabled = disabled;
    }
  });
}

function getFlightId(flightNumber) {
  return ethers.keccak256(ethers.toUtf8Bytes(flightNumber));
}

function resolveFlightNumber(flightId) {
  return FLIGHTS.find((flight) => getFlightId(flight) === flightId) || shortenAddress(flightId);
}

function formatEth(value) {
  return `${Number(ethers.formatEther(value)).toFixed(4)} ETH`;
}

function formatTimestamp(value) {
  return new Date(Number(value) * 1000).toLocaleString();
}

function shortenAddress(value) {
  const text = value.toString();
  return `${text.slice(0, 6)}...${text.slice(-4)}`;
}

function logMessage(message, type = "info") {
  const item = document.createElement("div");
  item.className = `log-item ${type}`;
  item.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
  el.activityLog.prepend(item);
}

function normalizeError(error) {
  const message =
    error?.shortMessage ||
    error?.reason ||
    error?.message ||
    "Transaction failed.";

  if (/could not decode/i.test(message)) {
    return "Contract response could not be decoded. This usually means wrong network, wrong contract address, or stale deployment.";
  }

  return (
    message
  );
}

syncActionState();
