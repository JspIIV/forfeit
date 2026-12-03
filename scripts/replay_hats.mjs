// Puts Hats Protocol v1 and the HatsModuleFactory on GenLayer Chain at their canonical addresses, byte for byte.
//
// Both were deployed everywhere through the deterministic CREATE2 deployer (0x4e59b448...) with salt 0x4a75. That
// deployer exists on GenLayer Chain too, so we send it the exact calldata of the original deployments, read from their
// creation transactions on Base Sepolia. A CREATE2 address commits to the init code, so landing on the canonical
// address is itself the proof that the bytes are the same; scripts/verify_hats.mjs checks the runtime code as well.
//   node scripts/replay_hats.mjs
import { JsonRpcProvider, Wallet, getAddress, keccak256, concat } from 'ethers';
import fs from 'fs'; import os from 'os'; import path from 'path';

const CHAIN = 'https://rpc.testnet-chain.genlayer.com';
const SOURCE = 'https://sepolia.base.org';
const DEPLOYER = '0x4e59b44847b379578588920cA78FbF26c0B4956C';
export const HATS = {
  hats: { address: '0x3bc1A0Ad72417f2d411118085256fC53CBdDd137', creationTx: '0xfe9f7a9d872daf7eb8c5aa502a73bfa0b6cadd1453f17241260f673c23b2facd' },
  moduleFactory: { address: '0x0a3f85fa597B6a967271286aA0724811acDF5CD9', creationTx: '0xb7eb53e500253b6cf9def24d6e421af58bc3be9971cf76519a25c7dea90f50e4' },
};

const chain = new JsonRpcProvider(CHAIN), source = new JsonRpcProvider(SOURCE);
const w = (await Wallet.fromEncryptedJson(fs.readFileSync(path.join(os.homedir(), '.genlayer', 'keystores', 'pchg.json'), 'utf8'), process.env.PCHG)).connect(chain);
console.log('sender', w.address, 'balance', (await chain.getBalance(w.address)).toString());
if ((await chain.getCode(DEPLOYER)) === '0x') throw new Error('no CREATE2 deployer on GenLayer Chain');

const out = {};
for (const [name, c] of Object.entries(HATS)) {
  const tx = await source.getTransaction(c.creationTx);
  if (getAddress(tx.to) !== getAddress(DEPLOYER)) throw new Error(name + ': not a CREATE2 deployer transaction');
  const salt = '0x' + tx.data.slice(2, 66), init = '0x' + tx.data.slice(66);
  const predicted = getAddress('0x' + keccak256(concat(['0xff', DEPLOYER, salt, keccak256(init)])).slice(26));
  if (predicted !== getAddress(c.address)) throw new Error(`${name}: init code does not lead to the canonical address (${predicted})`);
  const code = await chain.getCode(c.address);
  if (code !== '0x') { console.log(name, 'already on GenLayer Chain at', c.address); out[name] = { address: c.address, already: true }; continue; }
  const gasLimit = (await chain.estimateGas({ from: w.address, to: DEPLOYER, data: tx.data })) * 12n / 10n;
  const sent = await w.sendTransaction({ to: DEPLOYER, data: tx.data, gasLimit });
  const rc = await sent.wait();
  const landed = await chain.getCode(c.address);
  const sourceCode = await source.getCode(c.address);
  console.log(name, rc.status === 1 ? 'deployed' : 'FAILED', 'tx', sent.hash, 'gas', rc.gasUsed.toString(), 'runtime match', landed === sourceCode);
  out[name] = { address: c.address, tx: sent.hash, runtimeMatchesBaseSepolia: landed === sourceCode, salt, initCodeHash: keccak256(init) };
}
fs.mkdirSync('results', { recursive: true });
fs.writeFileSync('results/hats_replay.json', JSON.stringify(out, null, 1));
