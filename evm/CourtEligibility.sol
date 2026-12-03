// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import { HatsEligibilityModule } from "./lib/hats-module/HatsEligibilityModule.sol";
import { HatsModule } from "./lib/hats-module/HatsModule.sol";

/// @title CourtEligibility: Internet Court as a Hats Protocol eligibility module
/// @notice A hat's admin writes the hat's rule in plain words. Anybody may take a transaction the wearer made to
/// Internet Court, a GenLayer Intelligent Contract that reads it from its chain and rules whether it breaks the rule.
/// A wearer the court finds breaking it is no longer eligible for the hat and is in bad standing, so Hats itself stops
/// counting them as a wearer: no admin has to act, no key is trusted, nothing is relayed.
/// @dev One instance per hat, made by the canonical HatsModuleFactory as a clone of this implementation.
///   Immutable args, after the factory's own (implementation, HATS, hatId): the court's address. The court is an
///   Intelligent Contract on GenLayer; its messages reach GenLayer Chain from that same address.
///   Init data: abi.encode(string rule). The rule cannot be changed afterwards.
contract CourtEligibility is HatsEligibilityModule {
  error NotCourt();
  error EmptyRule();
  error RuleTooLong();
  error AlreadyRuled(bytes32 caseId);
  error BadVerdict();

  event RuleSet(uint256 indexed hatId, string rule);
  /// @param verdict 1 = KEEPS the rule, 2 = BREAKS it
  event Ruled(bytes32 indexed caseId, address indexed wearer, uint8 verdict);

  uint8 public constant KEEPS = 1;
  uint8 public constant BREAKS = 2;

  /// @notice The hat's rule, fixed at creation.
  string public rule;
  /// @notice When the rule was set: conduct before this moment is never judged against it.
  uint64 public since;
  /// @notice The case that took the hat from a wearer, or zero.
  mapping(address => bytes32) public removedBy;
  /// @notice Every ruling the court has written here: 0 none, 1 KEEPS, 2 BREAKS.
  mapping(bytes32 => uint8) public verdictOf;
  uint256 public rulings;

  constructor(string memory _version) HatsModule(_version) { }

  /// @notice The court: the only address that can write a ruling.
  function COURT() public pure returns (address) {
    return _getArgAddress(72);
  }

  function _setUp(bytes calldata _initData) internal override {
    string memory r = abi.decode(_initData, (string));
    if (bytes(r).length == 0) revert EmptyRule();
    if (bytes(r).length > 4000) revert RuleTooLong();
    rule = r;
    since = uint64(block.timestamp);
    emit RuleSet(hatId(), r);
  }

  /// @inheritdoc HatsEligibilityModule
  /// @dev Only this module's own hat is judged here; for any other hat it has no say.
  function getWearerStatus(address _wearer, uint256 _hatId)
    public
    view
    override
    returns (bool eligible, bool standing)
  {
    if (_hatId != hatId()) return (true, true);
    bool out = removedBy[_wearer] != bytes32(0);
    return (!out, !out);
  }

  /// @notice The court's ruling on one case, written by the court itself. Each case is ruled once.
  function settle(bytes32 caseId, address wearer, uint8 verdict) external {
    if (msg.sender != COURT()) revert NotCourt();
    if (verdict != KEEPS && verdict != BREAKS) revert BadVerdict();
    if (verdictOf[caseId] != 0) revert AlreadyRuled(caseId);
    verdictOf[caseId] = verdict;
    rulings++;
    if (verdict == BREAKS && removedBy[wearer] == bytes32(0)) removedBy[wearer] = caseId;
    emit Ruled(caseId, wearer, verdict);
  }

  /// @notice Everything the court reads about this module, in one call.
  function about() external view returns (address court, address hats, uint256 hat, uint64 ruleSince, uint256 count) {
    return (COURT(), address(HATS()), hatId(), since, rulings);
  }
}
