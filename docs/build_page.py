"""Builds docs/index.html from page_body.html, page_script.html and design.css, with the deployed addresses and the proof.

    python docs/build_page.py
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")


def read(*p):
    with open(os.path.join(*p), encoding="utf-8") as f:
        return f.read()


def maybe(*p):
    return json.loads(read(*p)) if os.path.exists(os.path.join(*p)) else None


dep = json.loads(read(ROOT, "deployment.json"))
proof = maybe(ROOT, "results", "proof.json") or {}
keep = {"court": dep["court"]["address"], "hats": dep["hats"], "factory": dep["module_factory"], "implementation": dep["implementation"]["address"],
        "module": dep["module"]["address"], "token": dep["testusd"]["address"], "vendor": dep["vendor"], "rule": dep["rule"]}
# The attacks run against the proof's DAO: pchg broke the rule and lost the treasury signer hat; padv is the DAO's admin.
removed = (proof.get("cases") or {}).get("unlimited_approval")
attack = {}
if removed and removed.get("verdict") == "VIOLATES" and (proof.get("landed") or {}).get("unlimited_approval") == 2:
    attack = {"hat": dep["signer_hat"], "module": dep["module"]["address"], "admin": dep["wearers"]["padv"], "removed": dep["wearers"]["pchg"],
              "case": removed["caseId"]}
page_proof = {"checks": [{"label": c["label"], "ok": c["ok"]} for c in proof.get("checks", [])], "attack": attack}
errors, seen = [], set()
for x in json.loads(read(ROOT, "evm", "abi", "CourtEligibility.json"))["abi"]:
    if x.get("type") == "error" and x["name"] not in seen:
        seen.add(x["name"])
        errors.append(x)
script = read(HERE, "page_script.html").replace("__DEP__", json.dumps(keep)).replace("__PROOF__", json.dumps(page_proof)).replace("__ERRORS__", json.dumps(errors))
head = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Forfeit: break the rule, lose the hat</title>
<meta name="description" content="An open source GenLayer testnet demo: Internet Court as a Hats Protocol eligibility module. A wearer whose transaction breaks the hat's plain-language rule loses the hat, with nobody acting." />
<link rel="icon" href="logo.svg" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500..800&family=Inter+Tight:wght@400;500;600&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet" />
<style>
""" + read(HERE, "design.css") + """
</style>
</head>
"""
with open(os.path.join(HERE, "index.html"), "w", encoding="utf-8", newline="\n") as f:
    f.write(head + read(HERE, "page_body.html") + script)
print("docs/index.html written,", len(page_proof["checks"]), "checks, attacks", bool(attack))
