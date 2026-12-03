// Checks, with no wallet, that what Forfeit runs on is what it says it is:
//   1. Hats Protocol v1 and the HatsModuleFactory on GenLayer Chain have the same runtime code, byte for byte, as Hats'
//      own deployments at the same addresses on Base Sepolia and Ethereum
//   2. the CourtEligibility implementation on GenLayer Chain is evm/CourtEligibility.sol compiled here
//   3. the Example DAO's module is a clone of that implementation made by Hats' factory, names this court and Hats,
//      and is the eligibility module of the treasury signer hat
//   node scripts/verify_hats.mjs
import { JsonRpcProvider, Contract, solidityPacked } from 'ethers';
import { compile } from './compile.mjs';
import { provider as chain, HATS, FACTORY, HATS_ABI, FACTORY_ABI, dep as loadDep } from './common.mjs';

const dep = loadDep();
const refs = { 'Base Sepolia': new JsonRpcProvider('https://sepolia.base.org', 84532), Ethereum: new JsonRpcProvider('https://ethereum-rpc.publicnode.com', 1) };
let ok = true;
const say = (pass, text) => { ok = ok && pass; console.log((pass ? '  PASS ' : '  FAIL ') + text); };

for (const [name, address] of [['Hats Protocol v1', HATS], ['HatsModuleFactory', FACTORY]]) {
  const here = await chain.getCode(address);
  for (const [net, p] of Object.entries(refs)) {
    const there = await p.getCode(address);
    say(here.length > 2 && here === there, `${name} at ${address}: GenLayer Chain runtime ${(here.length - 2) / 2} bytes, identical to ${net}`);
  }
}

const c = compile('CourtEligibility');
const blank = (hex) => {
  let s = hex.slice(2);
  for (const list of Object.values(c.immutables)) for (const { start, length } of list) s = s.slice(0, start * 2) + '0'.repeat(length * 2) + s.slice((start + length) * 2);
  return s;
};
const implCode = await chain.getCode(dep.implementation.address);
say(blank(implCode) === blank(c.runtime), `CourtEligibility at ${dep.implementation.address} is evm/CourtEligibility.sol compiled with solc 0.8.30 (${(implCode.length - 2) / 2} bytes)`);

const factory = new Contract(FACTORY, FACTORY_ABI, chain), hats = new Contract(HATS, HATS_ABI, chain);
const mod = new Contract(dep.module.address, compile('CourtEligibility').abi, chain);
const hat = BigInt(dep.signer_hat);
const predicted = await factory.getHatsModuleAddress(dep.implementation.address, hat, solidityPacked(['address'], [dep.court.address]), 0);
say(predicted === dep.module.address, `the Example DAO's module ${dep.module.address} is the factory's clone of CourtEligibility for the hat, naming the court`);
const about = await mod.about();
say(about.court === dep.court.address && about.hats === HATS && about.hat === hat, `the module names the court ${about.court} and Hats at ${about.hats}`);
say((await mod.rule()) === dep.rule, 'the module holds the rule the DAO set, word for word');
say((await hats.getHatEligibilityModule(hat)) === dep.module.address, 'the treasury signer hat uses the module for eligibility');
console.log(ok ? '\nall checks passed' : '\nSOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
