// Compiles our own EVM contracts (evm/CourtEligibility.sol and evm/TestUSD.sol) with solc 0.8.30, viaIR, optimizer
// 200 runs, EVM version cancun (what GenLayer Chain runs). Hats Protocol and the HatsModuleFactory are not compiled
// here: they are Hats' own deployments, replayed byte for byte to their canonical addresses (scripts/replay_hats.mjs).
//   node scripts/compile.mjs        writes evm/abi/*.json
import { createRequire } from 'module';
import fs from 'fs'; import path from 'path'; import url from 'url';

const require = createRequire(import.meta.url);
export const ROOT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..');
export const SETTINGS = { viaIR: true, optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun' };
export const SOURCES = { CourtEligibility: 'evm/CourtEligibility.sol', TestUSD: 'evm/TestUSD.sol' };
const VERSION = 'v0.8.30+commit.73712a01';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').split(String.fromCharCode(13, 10)).join(String.fromCharCode(10));

let solc = null;
function compiler() {
  if (solc) return solc;
  const cached = path.join(ROOT, 'tools', 'soljson-v0.8.30.cjs'); // the official build
  if (!fs.existsSync(cached)) throw new Error(`missing ${cached}: copy the official soljson ${VERSION} build there`);
  solc = require('solc/wrapper')(require(cached));
  return solc;
}

export function compile(name) {
  const s = compiler(), file = SOURCES[name];
  const imports = (p) => fs.existsSync(path.join(ROOT, p)) ? { contents: read(p) } : { error: 'not found: ' + p };
  const out = JSON.parse(s.compile(JSON.stringify({
    language: 'Solidity', sources: { [file]: { content: read(file) } },
    settings: { ...SETTINGS, outputSelection: { [file]: { [name]: ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences'] } } },
  }), { import: imports }));
  const errs = (out.errors || []).filter((e) => e.severity === 'error');
  if (errs.length) throw new Error(errs.map((e) => e.formattedMessage).join('\n'));
  const c = out.contracts[file][name];
  return { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object, runtime: '0x' + c.evm.deployedBytecode.object, immutables: c.evm.deployedBytecode.immutableReferences || {} };
}

if (process.argv[1] && url.pathToFileURL(process.argv[1]).href === import.meta.url) {
  fs.mkdirSync(path.join(ROOT, 'evm', 'abi'), { recursive: true });
  for (const name of Object.keys(SOURCES)) {
    const c = compile(name);
    fs.writeFileSync(path.join(ROOT, 'evm', 'abi', name + '.json'), JSON.stringify({ abi: c.abi, bytecode: c.bytecode }, null, 1));
    console.log(name, (c.runtime.length - 2) / 2, 'bytes runtime');
  }
}
