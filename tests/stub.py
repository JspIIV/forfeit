"""A stub of the GenLayer runtime, enough to run contracts/forfeit.py in plain Python.

GenLayer Chain (the CourtEligibility modules and Hats) is served from memory, and so are the RPCs the court reads
transactions from; the judges are a function the test sets.
"""

import io
import json
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
CONTRACT = os.path.join(HERE, "..", "contracts", "forfeit.py")
COURT = "0x" + "c0" * 20


class _Store:
    def __init__(self, kind): self.kind = kind
    def __class_getitem__(cls, item): return cls("map" if isinstance(item, tuple) else "list")
    def make(self): return {} if self.kind == "map" else []


class _Address:
    def __init__(self, h): self.as_hex = str(h.as_hex if isinstance(h, _Address) else h)


class _Return:
    def __init__(self, calldata): self.calldata = calldata


class RoundFailed(Exception):
    pass


def _hex(a):
    return a.as_hex.lower() if isinstance(a, _Address) else str(a).lower()


class World:
    """GenLayer Chain's modules and Hats, and the transactions each RPC serves."""

    def __init__(self):
        self.modules = {}    # address -> dict(court, hats, hat, since, rule, removed{wearer: case}, verdicts{case: v})
        self.wearers = {}    # (wearer, hat) -> bool
        self.eligibility = {}  # hat -> module address
        self.rpc = {}        # url -> {tx hash: dict(tx, receipt, time)}
        self.tokens = {}     # url -> {token: (symbol, decimals)}
        self.emitted = []    # (module, case hex, wearer, verdict)
        self.down = False

    def module(self, addr, hat, rule, since=1000, court=COURT, hats="0x3bc1a0ad72417f2d411118085256fc53cbddd137"):
        self.modules[addr] = dict(court=court, hats=hats, hat=hat, since=since, rule=rule, removed={}, verdicts={})
        self.eligibility[hat] = addr

    def serve(self, urls, h, tx, receipt, time):
        for u in urls:
            self.rpc.setdefault(u, {})[h] = dict(tx=tx, receipt=receipt, time=time)


def make_interface(w):
    def contract_interface(cls):
        name = cls.__name__

        class Proxy:
            def __init__(self, address):
                self.address = _hex(address)

            def view(self):
                if w.down:
                    raise IOError("GenLayer Chain unreachable")
                addr = self.address
                if name == "Module":
                    m = w.modules.get(addr)
                    if m is None:
                        def nope(*a):
                            raise RuntimeError("execution reverted")
                        return types.SimpleNamespace(about=nope, rule=nope, removedBy=nope, verdictOf=nope)
                    return types.SimpleNamespace(
                        about=lambda: (m["court"], m["hats"], m["hat"], m["since"], len(m["verdicts"])),
                        rule=lambda: m["rule"],
                        removedBy=lambda who: bytes.fromhex(m["removed"].get(_hex(who), "00" * 32)),
                        verdictOf=lambda c: m["verdicts"].get(bytes(c).hex(), 0))
                if name == "Hats":
                    return types.SimpleNamespace(
                        isWearerOfHat=lambda who, hat: w.wearers.get((_hex(who), int(hat)), False),
                        getHatEligibilityModule=lambda hat: w.eligibility.get(int(hat), "0x" + "0" * 40))
                raise AssertionError(name)

            def emit(self, value=0):
                addr = self.address

                def settle(case, wearer, verdict):
                    w.emitted.append((addr, bytes(case).hex(), _hex(wearer), int(verdict)))
                    m = w.modules[addr]
                    m["verdicts"][bytes(case).hex()] = int(verdict)
                    if int(verdict) == 2:
                        m["removed"].setdefault(_hex(wearer), bytes(case).hex())
                return types.SimpleNamespace(settle=settle)

        return Proxy
    return contract_interface


class _Resp:
    def __init__(self, doc): self.status, self.body = 200, json.dumps(doc).encode("utf-8")


class _Web:
    def __init__(self, w): self.w = w

    def post(self, url, body=b"", headers=None):
        req = json.loads(body.decode("utf-8"))
        served = self.w.rpc.get(url, {})
        method, params = req["method"], req["params"]
        result = None
        if method == "eth_getTransactionByHash":
            got = served.get(params[0])
            result = dict(got["tx"], hash=params[0]) if got else None
        elif method == "eth_getTransactionReceipt":
            got = served.get(params[0])
            result = dict(got["receipt"], blockNumber=hex(int(got["time"]))) if got else None
        elif method == "eth_getBlockByNumber":
            result = {"timestamp": params[0]}  # the stub's block number is its time
        elif method == "eth_call":
            to, data = params[0]["to"].lower(), params[0]["data"]
            tok = self.w.tokens.get(url, {}).get(to)
            if tok is None:
                return _Resp({"jsonrpc": "2.0", "id": 1, "error": {"code": 3, "message": "execution reverted"}})
            if data == "0x95d89b41":
                raw = tok[0].encode()
                result = "0x" + (32).to_bytes(32, "big").hex() + len(raw).to_bytes(32, "big").hex() + (raw + b"\0" * (-len(raw) % 32)).hex()
            else:
                result = "0x" + int(tok[1]).to_bytes(32, "big").hex()
        return _Resp({"jsonrpc": "2.0", "id": 1, "result": result})


class _Nondet:
    def __init__(self, w):
        self.judge = None     # task -> reply text
        self.tasks = []
        self.web = _Web(w)

    def exec_prompt(self, task):
        self.tasks.append(task)
        return self.judge(task)


class _VM:
    Return = _Return

    def run_nondet(self, lead, agree):
        leader = lead()
        if not agree(_Return(leader)):
            raise RoundFailed("validators did not agree")
        return leader


def load():
    w = World()
    gl = types.ModuleType("genlayer")
    gl.public = types.SimpleNamespace(write=lambda fn: fn, view=lambda fn: fn)
    gl.message = types.SimpleNamespace(sender_address=_Address("0x" + "1" * 40), contract_address=_Address(COURT))
    gl.nondet = _Nondet(w)
    gl.vm = _VM()
    gl.storage = types.SimpleNamespace(TreeMap=_Store, DynArray=_Store)
    gl.contract = types.SimpleNamespace(Contract=object)
    gl.Address = _Address
    gl.u8 = gl.u64 = gl.u256 = int
    gl.evm = types.SimpleNamespace(contract_interface=make_interface(w), bytes32=bytes)
    sys.modules["genlayer"] = gl
    module = types.ModuleType("forfeit_under_test")
    exec(compile(io.open(CONTRACT, encoding="utf-8").read(), CONTRACT, "exec"), module.__dict__)
    return module, gl, w


def fresh(module):
    c = module.Forfeit.__new__(module.Forfeit)
    for field, declared in module.Forfeit.__annotations__.items():
        if isinstance(declared, _Store):
            setattr(c, field, declared.make())
    c.__init__()
    return c
