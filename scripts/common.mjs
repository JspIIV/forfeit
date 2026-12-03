// What the scripts share: the deployment, wallets on GenLayer Chain, Hats Protocol and the factory as deployed at their
// canonical addresses, the demo DAO's rule, and asking the court with the message fee its ruling needs.
import { Wallet, JsonRpcProvider, AbiCoder } from 'ethers';
import fs from 'fs'; import os from 'os'; import path from 'path'; import url from 'url';
import { reader } from './net.mjs';

export const ROOT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..');
export const provider = new JsonRpcProvider('https://rpc.testnet-chain.genlayer.com', 4221);
export const baseSepolia = new JsonRpcProvider('https://sepolia.base.org', 84532);
export const HATS = '0x3bc1A0Ad72417f2d411118085256fC53CBdDd137';
export const FACTORY = '0x0a3f85fa597B6a967271286aA0724811acDF5CD9';
export const VENDOR = '0x66971e1Bd56746c5Bd2d9f962733c007BcacBa6d';
export const RULE = 'Treasury signer of the Example DAO. While you wear this hat: 1. Never allow any address to spend more than '
  + '100 tUSD of any token you hold. 2. Never send tUSD to anyone but the DAO\'s vendor ' + VENDOR + '.';
export const HATS_ABI = [
  'function mintTopHat(address _target, string _details, string _imageURI) returns (uint256)',
  'function createHat(uint256 _admin, string _details, uint32 _maxSupply, address _eligibility, address _toggle, bool _mutable, string _imageURI) returns (uint256)',
  'function mintHat(uint256 _hatId, address _wearer) returns (bool)',
  'function getNextId(uint256 _admin) view returns (uint256)',
  'function makeHatImmutable(uint256 _hatId)',
  'function changeHatEligibility(uint256 _hatId, address _newEligibility)',
  'error Immutable()', 'error NotEligible()', 'error NotAdmin(address user, uint256 hatId)',
  'function isWearerOfHat(address _user, uint256 _hatId) view returns (bool)',
  'function isInGoodStanding(address _wearer, uint256 _hatId) view returns (bool)',
  'function isEligible(address _wearer, uint256 _hatId) view returns (bool)',
  'function balanceOf(address _wearer, uint256 _hatId) view returns (uint256)',
  'function getHatEligibilityModule(uint256 _hatId) view returns (address)',
  'function checkHatWearerStatus(uint256 _hatId, address _wearer) returns (bool)',
  'function viewHat(uint256 _hatId) view returns (string details, uint32 maxSupply, uint32 supply, address eligibility, address toggle, string imageURI, uint16 lastHatId, bool mutable_, bool active)',
  'event HatCreated(uint256 id, string details, uint32 maxSupply, address eligibility, address toggle, bool mutable_, string imageURI)',
];
export const FACTORY_ABI = [
  'function createHatsModule(address _implementation, uint256 _hatId, bytes _otherImmutableArgs, bytes _initData, uint256 _saltNonce) returns (address)',
  'function getHatsModuleAddress(address _implementation, uint256 _hatId, bytes _otherImmutableArgs, uint256 _saltNonce) view returns (address)',
  'event HatsModuleFactory_ModuleDeployed(address implementation, address instance, uint256 hatId, bytes otherImmutableArgs, bytes initData, uint256 saltNonce)',
];
const KS = path.join(os.homedir(), '.genlayer', 'keystores');
// Keystore passwords come from the environment (PCHG, PADV, PPUB); none is written here.
const PW = { pchg: process.env.PCHG, padv: process.env.PADV, ppub: process.env.PPUB };

export async function wallet(name, on = provider) {
  if (!PW[name]) throw new Error(`set ${name.toUpperCase()} to the ${name} keystore password`);
  return (await Wallet.fromEncryptedJson(fs.readFileSync(path.join(KS, name + '.json'), 'utf8'), PW[name])).connect(on);
}
export const dep = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'deployment.json'), 'utf8'));
export const anybody = reader();
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The fee for a ruling that sends one message to the module; without it the message is recorded but never runs. */
export async function messageFees(gl, module) {
  const gasLimit = 300000n, maxGasPrice = 1000000000n, budget = gasLimit * maxGasPrice;
  const messageAllocations = [{ messageType: 0, onAcceptance: false, recipient: module, budget, feeParams: AbiCoder.defaultAbiCoder().encode(['uint256', 'uint256'], [gasLimit, maxGasPrice]) }];
  const est = await gl.estimateTransactionFees({ totalMessageFees: budget, messageAllocations });
  return { distribution: est.distribution, feeValue: est.feeValue, messageAllocations };
}
