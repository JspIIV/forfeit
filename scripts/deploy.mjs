// Deploy Forfeit and set up the demo DAO. Resumable: each step is recorded in deployment.json.
//   1. TestUSD and the CourtEligibility implementation on GenLayer Chain, the court on GenLayer Bradbury
//   2. the Example DAO in Hats Protocol (canonical, replayed by scripts/replay_hats.mjs): a top hat worn by padv,
//      and a "Treasury signer" hat whose eligibility module is a CourtEligibility instance made by Hats' own
//      HatsModuleFactory, naming the court and holding the hat's rule
//   3. the signer hat minted to three wearers: pchg, ppub and padv
//   node scripts/deploy.mjs
import { ContractFactory, Contract, AbiCoder, solidityPacked, Interface } from 'ethers';
import fs from 'fs'; import path from 'path';
import { compile } from './compile.mjs';
import { client, fees, EXPLORER } from './net.mjs';
import { ROOT, wallet, provider, HATS, FACTORY, HATS_ABI, FACTORY_ABI, VENDOR, RULE, sleep } from './common.mjs';

const OUT = path.join(ROOT, 'deployment.json');
const dep = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { network: 'genlayer testnet bradbury phase 3', chain_id: 4221 };
const save = () => fs.writeFileSync(OUT, JSON.stringify(dep, null, 2));
const padv = await wallet('padv'), pchg = await wallet('pchg'), ppub = await wallet('ppub');
dep.deployer = padv.address;
dep.hats = HATS; dep.module_factory = FACTORY; dep.vendor = VENDOR; dep.rule = RULE;

async function evmDeploy(key, name, args = []) {
  if (dep[key]?.address) return dep[key].address;
  const c = compile(name);
  const d = await new ContractFactory(c.abi, c.bytecode, padv).deploy(...args);
  await d.waitForDeployment();
  dep[key] = { address: await d.getAddress(), tx: d.deploymentTransaction().hash };
  save();
  console.log(name, dep[key].address);
  return dep[key].address;
}

const usdAddr = await evmDeploy('testusd', 'TestUSD');
const impl = await evmDeploy('implementation', 'CourtEligibility', ['1.0.0']);

if (!dep.court?.address) {
  const gl = client(padv.privateKey);
  const code = fs.readFileSync(path.join(ROOT, 'contracts', 'forfeit.py'), 'utf8');
  const hash = await gl.deployContract({ code, args: [], fees: await fees(gl) });
  console.log('court deploy tx', hash);
  for (let i = 0; i < 90; i++) {
    await sleep(10000);
    const tx = await gl.getTransaction({ hash });
    if (['ACCEPTED', 'FINALIZED'].includes(tx.statusName)) {
      if (tx.txExecutionResultName !== 'FINISHED_WITH_RETURN') { console.error('court deploy failed', tx.txExecutionResultName); process.exit(1); }
      dep.court = { address: tx.txDataDecoded?.contractAddress || tx.recipient, tx: hash, deployed_at: new Date().toISOString() };
      save();
      console.log('court', dep.court.address);
      break;
    }
  }
  if (!dep.court?.address) { console.error('court deploy did not finish'); process.exit(1); }
}

// A transaction a wearer makes before the rule exists: the court must refuse to judge it against the rule.
const usd = (s) => new Contract(usdAddr, compile('TestUSD').abi, s);
if (!dep.before_rule_tx) {
  const t = await usd(ppub).mint(500n * 10n ** 18n);
  await t.wait();
  dep.before_rule_tx = t.hash; save();
  console.log('before-rule tx (ppub mints tUSD)', t.hash);
  await sleep(3000);
}

const hats = new Contract(HATS, HATS_ABI, padv);
if (!dep.top_hat) {
  const rc = await (await hats.mintTopHat(padv.address, 'Example DAO', '')).wait();
  const ev = rc.logs.map((l) => { try { return hats.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === 'HatCreated');
  dep.top_hat = '0x' + ev.args.id.toString(16).padStart(64, '0'); save();
  console.log('top hat', dep.top_hat);
}
if (!dep.signer_hat) {
  const next = await hats.getNextId(BigInt(dep.top_hat));
  dep.signer_hat = '0x' + next.toString(16).padStart(64, '0'); save();
}
const signerHat = BigInt(dep.signer_hat);

if (!dep.module?.address) {
  const factory = new Contract(FACTORY, FACTORY_ABI, padv);
  const other = solidityPacked(['address'], [dep.court.address]);
  const init = AbiCoder.defaultAbiCoder().encode(['string'], [RULE]);
  const predicted = await factory.getHatsModuleAddress(impl, signerHat, other, 0);
  const t = await factory.createHatsModule(impl, signerHat, other, init, 0);
  await t.wait();
  dep.module = { address: predicted, tx: t.hash }; save();
  console.log('CourtEligibility instance', predicted);
}

if (!dep.hat_created) {
  const t = await hats.createHat(BigInt(dep.top_hat), 'Treasury signer of the Example DAO', 5, dep.module.address, padv.address, true, '');
  await t.wait();
  dep.hat_created = t.hash; save();
  console.log('signer hat created', dep.signer_hat);
}
dep.wearers = dep.wearers || {};
for (const [name, w] of [['pchg', pchg], ['ppub', ppub], ['padv', padv]]) {
  if (dep.wearers[name]) continue;
  if (!(await hats.isWearerOfHat(w.address, signerHat))) await (await hats.mintHat(signerHat, w.address)).wait();
  dep.wearers[name] = w.address; save();
  console.log('signer hat minted to', name, w.address);
}
const m = new Contract(dep.module.address, compile('CourtEligibility').abi, provider);
const about = await m.about();
console.log('module: court', about.court, 'hats', about.hats, 'hat', '0x' + about.hat.toString(16), 'since', about.ruleSince.toString());
console.log('eligibility of the hat', await hats.getHatEligibilityModule(signerHat));
dep.explorer = { court: EXPLORER + '/address/' + dep.court.address, chain: 'https://scan.testnet-chain.genlayer.com/address/' + dep.module.address };
save();
