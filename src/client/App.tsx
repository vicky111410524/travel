import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  createOrJoinRoom,
  updateRoomMembers,
  addExpenseLocal,
  deleteExpenseLocal,
  syncRoomWithServer,
  pickColor,
} from './db';
import { calculateSettlements, Member } from '../core/settlement';

interface SessionState {
  roomId: string;
  userId: string;
  userName: string;
}

export default function App() {
  const [session, setSession] = useState<SessionState | null>(() => {
    const saved = localStorage.getItem('tripsplit_session');
    return saved ? JSON.parse(saved) : null;
  });

  // 登入大廳表單狀態
  const [authMode, setAuthMode] = useState<'create' | 'join'>('create');
  const [userNameInput, setUserNameInput] = useState('');
  const [roomNameInput, setRoomNameInput] = useState('');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const handleEnterRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userNameInput.trim()) {
      setAuthError('請先輸入你的顯示名稱！');
      return;
    }
    if (authMode === 'join' && !roomCodeInput.trim()) {
      setAuthError('請輸入 6 碼房間 ID！');
      return;
    }

    setAuthError('');
    setAuthLoading(true);
    try {
      const { room, currentUserId } = await createOrJoinRoom({
        mode: authMode,
        userName: userNameInput,
        roomName: roomNameInput,
        roomId: roomCodeInput,
      });

      const nextSession: SessionState = {
        roomId: room.roomId,
        userId: currentUserId,
        userName: userNameInput.trim(),
      };
      localStorage.setItem('tripsplit_session', JSON.stringify(nextSession));
      setSession(nextSession);
    } catch (err: any) {
      setAuthError(err.message || '進入房間失敗，請稍後再試');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLeaveRoom = () => {
    localStorage.removeItem('tripsplit_session');
    setSession(null);
  };

  if (!session) {
    return (
      <div className="auth-wrapper">
        <div className="auth-card">
          <div className="brand-badge">✈️ TripSplit • 多人旅遊分帳房間</div>
          <h1 style={{ margin: '0 0 0.5rem', fontSize: '1.65rem', fontWeight: 800 }}>
            開始你的輕鬆旅程
          </h1>
          <p style={{ margin: '0 0 1.5rem', color: '#64748b', fontSize: '0.92rem' }}>
            輸入你的名字建立專屬分帳房間，或輸入好友分享的房間 ID 立即加入。
          </p>

          <div className="tab-switcher">
            <button
              type="button"
              className={`tab-btn ${authMode === 'create' ? 'active' : ''}`}
              onClick={() => { setAuthMode('create'); setAuthError(''); }}
            >
              ✨ 建立新房間
            </button>
            <button
              type="button"
              className={`tab-btn ${authMode === 'join' ? 'active' : ''}`}
              onClick={() => { setAuthMode('join'); setAuthError(''); }}
            >
              🔑 輸入 ID 加入
            </button>
          </div>

          <form onSubmit={handleEnterRoom}>
            <div className="field-group">
              <label className="field-label">你的顯示名字（登入身分）*</label>
              <input
                className="text-input"
                placeholder="例如：Vicky、小明"
                value={userNameInput}
                onChange={(e) => setUserNameInput(e.target.value)}
              />
            </div>

            {authMode === 'create' ? (
              <div className="field-group">
                <label className="field-label">行程房間名稱（選填）</label>
                <input
                  className="text-input"
                  placeholder="例如：東京五天四夜美食團"
                  value={roomNameInput}
                  onChange={(e) => setRoomNameInput(e.target.value)}
                />
              </div>
            ) : (
              <div className="field-group">
                <label className="field-label">房間邀請 ID *</label>
                <input
                  className="text-input"
                  placeholder="輸入 6 碼房間代碼（如 A8K9P2）"
                  value={roomCodeInput}
                  onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                  style={{ letterSpacing: '0.12em', fontWeight: 700, textTransform: 'uppercase' }}
                />
              </div>
            )}

            {authError && (
              <div style={{
                background: '#fef2f2',
                color: '#dc2626',
                padding: '10px 12px',
                borderRadius: 10,
                fontSize: '0.85rem',
                marginBottom: '1rem',
                border: '1px solid #fecaca'
              }}>
                {authError}
              </div>
            )}

            <button type="submit" className="primary-btn" disabled={authLoading}>
              {authLoading
                ? '正在進入房間...'
                : authMode === 'create'
                ? '建立房間並取得邀請 ID →'
                : '立即加入房間 →'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return <RoomDashboard session={session} onLeave={handleLeaveRoom} />;
}

function RoomDashboard({
  session,
  onLeave,
}: {
  session: SessionState;
  onLeave: () => void;
}) {
  const room = useLiveQuery(() => db.rooms.get(session.roomId), [session.roomId]);
  const expenses = useLiveQuery(
    () => db.expenses.where('roomId').equals(session.roomId).toArray(),
    [session.roomId]
  ) || [];

  const members = room?.members || [];
  const memberMap = Object.fromEntries(members.map((m) => [m.id, m]));

  // 成員管理狀態（改名 / 新增）
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [copied, setCopied] = useState(false);

  // 新增帳目表單狀態
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState(session.userId);
  const [splitAmong, setSplitAmong] = useState<string[]>([]);

  // 當成員變動時，預設全選所有成員分攤
  useEffect(() => {
    if (members.length > 0 && splitAmong.length === 0) {
      setSplitAmong(members.map((m) => m.id));
    }
    if (members.length > 0 && !members.some((m) => m.id === paidBy)) {
      setPaidBy(members[0].id);
    }
  }, [members]);

  // 定期背景同步（支援多人開啟同一個房間 ID 時自動同步最新資料）
  useEffect(() => {
    syncRoomWithServer(session.roomId).catch(() => {});
    const timer = setInterval(() => {
      syncRoomWithServer(session.roomId).catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [session.roomId]);

  const activeExpenses = expenses
    .filter((e) => !e.deleted)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const totalSpent = activeExpenses.reduce((sum, e) => sum + e.amount, 0);
  const settlements = calculateSettlements(activeExpenses);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(session.roomId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMemberName.trim();
    if (!trimmed) return;
    const nextMember: Member = {
      id: crypto.randomUUID(),
      name: trimmed,
      color: pickColor(members.length),
    };
    const nextList = [...members, nextMember];
    await updateRoomMembers(session.roomId, nextList);
    setSplitAmong((prev) => [...prev, nextMember.id]);
    setNewMemberName('');
  };

  const handleSaveRename = async (memberId: string) => {
    const trimmed = editingName.trim();
    if (trimmed) {
      const nextList = members.map((m) =>
        m.id === memberId ? { ...m, name: trimmed } : m
      );
      await updateRoomMembers(session.roomId, nextList);
    }
    setEditingMemberId(null);
  };

  const toggleSplitMember = (memberId: string) => {
    setSplitAmong((prev) =>
      prev.includes(memberId)
        ? prev.length > 1
          ? prev.filter((id) => id !== memberId)
          : prev
        : [...prev, memberId]
    );
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = Number(amount);
    if (!title.trim() || isNaN(numAmount) || numAmount <= 0) return;

    await addExpenseLocal({
      roomId: session.roomId,
      title: title.trim(),
      amount: Math.round(numAmount),
      currency: 'TWD',
      paidBy,
      splitAmong: splitAmong.length > 0 ? splitAmong : members.map((m) => m.id),
    });

    setTitle('');
    setAmount('');
  };

  return (
    <div className="app-container">
      {/* 頂部視覺橫幅與房間 ID 分享列 */}
      <header className="hero-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <span style={{ fontSize: '0.8rem', opacity: 0.85 }}>
              你好，<strong>{memberMap[session.userId]?.name || session.userName}</strong>
            </span>
            <span style={{ opacity: 0.4 }}>•</span>
            <button type="button" className="room-code-pill" onClick={handleCopyCode}>
              <span>房間 ID：{session.roomId}</span>
              <span style={{ background: '#4f46e5', padding: '2px 8px', borderRadius: 999, fontSize: '0.75rem' }}>
                {copied ? '✓ 已複製' : '複製邀請'}
              </span>
            </button>
          </div>
          <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800 }}>
            {room?.roomName || '旅遊分帳房間'}
          </h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.78rem', opacity: 0.8 }}>總支出金額</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 800 }}>
              NT$ {totalSpent.toLocaleString()}
            </div>
          </div>
          <button
            onClick={onLeave}
            style={{
              padding: '8px 14px',
              borderRadius: 12,
              border: '1px solid rgba(255,255,255,0.25)',
              background: 'rgba(255,255,255,0.1)',
              color: '#fff',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            切換房間
          </button>
        </div>
      </header>

      {/* 旅伴成員管理卡（點擊名字即可隨時修改分擔人姓名） */}
      <section className="card">
        <div className="card-title">
          <span>👥 旅伴與分擔人名單（點擊姓名可直接修改）</span>
          <span style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 500 }}>
            共 {members.length} 人
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
          {members.map((m) => (
            <div key={m.id} className="member-chip">
              <span className="avatar-dot" style={{ backgroundColor: m.color }}>
                {m.name.slice(0, 1).toUpperCase()}
              </span>
              {editingMemberId === m.id ? (
                <input
                  autoFocus
                  value={editingName}
                  onChange={(e) => setEditingName(e.target.value)}
                  onBlur={() => handleSaveRename(m.id)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveRename(m.id)}
                  style={{
                    width: 85,
                    padding: '2px 6px',
                    borderRadius: 6,
                    border: '1.5px solid #4f46e5',
                    fontSize: '0.85rem',
                  }}
                />
              ) : (
                <span
                  onClick={() => {
                    setEditingMemberId(m.id);
                    setEditingName(m.name);
                  }}
                  title="點擊修改姓名"
                  style={{ cursor: 'pointer' }}
                >
                  {m.name} ✎
                </span>
              )}
            </div>
          ))}

          <form onSubmit={handleAddMember} style={{ display: 'inline-flex', gap: 6 }}>
            <input
              placeholder="+ 新增旅伴名字"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              style={{
                padding: '6px 12px',
                borderRadius: 999,
                border: '1.5px dashed #cbd5e1',
                fontSize: '0.85rem',
                width: 135,
              }}
            />
            {newMemberName.trim() && (
              <button
                type="submit"
                style={{
                  padding: '6px 12px',
                  borderRadius: 999,
                  border: 'none',
                  background: '#4f46e5',
                  color: '#fff',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                加入
              </button>
            )}
          </form>
        </div>
      </section>

      <div className="grid-layout">
        {/* 左側：新增消費與歷史明細 */}
        <div>
          <section className="card">
            <h2 className="card-title">✍️ 記一筆新消費</h2>
            <form onSubmit={handleAddExpense}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="field-label">消費項目</label>
                  <input
                    className="text-input"
                    placeholder="例：敘敘苑燒肉、新幹線車票"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">金額 (NT$)</label>
                  <input
                    type="number"
                    className="text-input"
                    placeholder="0"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>
              </div>

              <div className="field-group">
                <label className="field-label">誰先墊付？</label>
                <select
                  className="text-input"
                  value={paidBy}
                  onChange={(e) => setPaidBy(e.target.value)}
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} 先付款
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                  <label className="field-label" style={{ margin: 0 }}>分攤對象（點擊切換）</label>
                  <button
                    type="button"
                    onClick={() => setSplitAmong(members.map((m) => m.id))}
                    style={{ border: 'none', background: 'none', color: '#4f46e5', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                  >
                    全選所有人
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {members.map((m) => {
                    const selected = splitAmong.includes(m.id);
                    return (
                      <button
                        type="button"
                        key={m.id}
                        className={`split-pill ${selected ? 'selected' : ''}`}
                        onClick={() => toggleSplitMember(m.id)}
                      >
                        {selected ? '✓ ' : ''}{m.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button type="submit" className="primary-btn">
                ＋ 加入消費紀錄
              </button>
            </form>
          </section>

          <section className="card">
            <h2 className="card-title">
              <span>🧾 消費明細紀錄</span>
              <span style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 500 }}>
                共 {activeExpenses.length} 筆
              </span>
            </h2>

            {activeExpenses.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2rem 1rem', color: '#94a3b8', fontSize: '0.9rem' }}>
                目前還沒有消費紀錄，從上方新增第一筆花費吧！
              </div>
            ) : (
              activeExpenses.map((item) => {
                const payer = memberMap[item.paidBy];
                const splitNames = item.splitAmong
                  .map((id) => memberMap[id]?.name || '未知成員')
                  .join('、');

                return (
                  <div key={item.id} className="expense-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span
                        className="avatar-dot"
                        style={{
                          width: 36,
                          height: 36,
                          fontSize: '0.9rem',
                          backgroundColor: payer?.color || '#64748b',
                        }}
                      >
                        {(payer?.name || '?').slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{item.title}</div>
                        <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 2 }}>
                          由 <strong>{payer?.name || '未知'}</strong> 付款 • 分攤：{splitNames}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ fontWeight: 800, fontSize: '1rem', color: '#0f172a' }}>
                        ${item.amount.toLocaleString()}
                      </span>
                      <button
                        onClick={() => deleteExpenseLocal(item.id, session.roomId)}
                        title="刪除此筆帳目"
                        style={{
                          border: 'none',
                          background: '#f1f5f9',
                          color: '#64748b',
                          width: 28,
                          height: 28,
                          borderRadius: 8,
                          cursor: 'pointer',
                          fontSize: '0.85rem',
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </section>
        </div>

        {/* 右側：最佳化結算建議卡片 */}
        <aside>
          <section className="card" style={{ position: 'sticky', top: '1.5rem' }}>
            <h2 className="card-title">💰 智慧結算建議</h2>
            <p style={{ fontSize: '0.82rem', color: '#64748b', marginTop: -6, marginBottom: '1rem' }}>
              系統已自動運算最少轉帳次數路徑：
            </p>

            {settlements.length === 0 ? (
              <div style={{
                background: '#f8fafc',
                borderRadius: 14,
                padding: '1.5rem',
                textAlign: 'center',
                color: '#64748b',
                fontSize: '0.9rem'
              }}>
                🎉 目前所有帳目已完全結清！
              </div>
            ) : (
              settlements.map((s, idx) => {
                const fromMember = memberMap[s.fromId];
                const toMember = memberMap[s.toId];
                return (
                  <div key={idx} className="settlement-item">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
                      <span className="avatar-dot" style={{ backgroundColor: fromMember?.color || '#64748b' }}>
                        {(fromMember?.name || '?').slice(0, 1).toUpperCase()}
                      </span>
                      <strong>{fromMember?.name || '成員'}</strong>
                      <span style={{ color: '#6366f1', fontWeight: 700 }}>→</span>
                      <strong>{toMember?.name || '成員'}</strong>
                    </div>
                    <div style={{ fontWeight: 800, color: '#4338ca', fontSize: '1rem' }}>
                      ${s.amount.toLocaleString()}
                    </div>
                  </div>
                );
              })
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
