export interface Member {
  id: string;
  name: string;
  color: string;
}

export interface ExpenseItem {
  id: string;
  roomId: string;
  title: string;
  amount: number;
  currency: string;
  paidBy: string; // Member ID
  splitAmong: string[]; // Member IDs
  updatedAt: number;
  deleted?: boolean;
}

export interface Transfer {
  fromId: string;
  toId: string;
  amount: number;
}

/**
 * 計算房間內最少轉帳次數的結算路徑（以 Member ID 運算，支援隨時改名）
 */
export function calculateSettlements(expenses: ExpenseItem[]): Transfer[] {
  const balances: Record<string, number> = {};

  for (const exp of expenses) {
    if (exp.deleted || exp.splitAmong.length === 0 || exp.amount <= 0) continue;

    balances[exp.paidBy] = (balances[exp.paidBy] || 0) + exp.amount;

    const count = exp.splitAmong.length;
    const baseShare = Math.floor(exp.amount / count);
    let remainder = exp.amount % count;

    for (const memberId of exp.splitAmong) {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder--;
      balances[memberId] = (balances[memberId] || 0) - (baseShare + extra);
    }
  }

  const debtors: { id: string; amount: number }[] = [];
  const creditors: { id: string; amount: number }[] = [];

  for (const [id, net] of Object.entries(balances)) {
    if (net < 0) debtors.push({ id, amount: -net });
    else if (net > 0) creditors.push({ id, amount: net });
  }

  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const settleAmount = Math.min(debtors[i].amount, creditors[j].amount);
    if (settleAmount > 0) {
      transfers.push({
        fromId: debtors[i].id,
        toId: creditors[j].id,
        amount: settleAmount,
      });
    }

    debtors[i].amount -= settleAmount;
    creditors[j].amount -= settleAmount;

    if (debtors[i].amount === 0) i++;
    if (creditors[j].amount === 0) j++;
  }

  return transfers;
}
