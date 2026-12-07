"""Shared interpretation helpers for My Space workflow actions."""


def expense_claim_decision(transition, next_state):
	"""Map a workflow transition to HRMS's supported Expense Claim decision."""
	if not transition or not next_state:
		return None
	action_name = (transition.action or "").casefold()
	state_name = (next_state.state or "").casefold()
	if "reject" in action_name or "reject" in state_name:
		return "Rejected"
	if "approv" in action_name or "approv" in state_name:
		return "Approved"
	if int(next_state.doc_status or 0) == 1:
		return "Approved"
	return None
