import { describe, it, expect } from 'vitest';
import { calculateSettlements, ExpenseItem } from '../src/core/settlement';

describe('分帳結算核心演算法測試', () => {
  it('應正確以成員 ID 計算最少轉帳路徑（支援隨時改名）', () => {
    const expenses: ExpenseItem[] = [
      {
        id: '1',
        roomId: 'ROOM01',
        title: '晚餐燒肉',
        amount: 3000,
        currency: 'TWD',
        paidBy: 'u1',
        splitAmong: ['u1', 'u2', 'u3'],
        updatedAt: 1000,
      },
      {
        id: '2',
        roomId: 'ROOM01',
        title: '計程車',
        amount: 600,
        currency: 'TWD',
        paidBy: 'u2',
        splitAmong: ['u1', 'u2', 'u3'],
        updatedAt: 2000,
      },
    ];

    const result = calculateSettlements(expenses);
    expect(result).toEqual([
      { fromId: 'u3', toId: 'u1', amount: 1200 },
      { fromId: 'u2', toId: 'u1', amount: 600 },
    ]);
  });
});
