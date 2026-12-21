import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../contexts/AuthContext';
import { RefreshCcw, LogOut, User, MessageSquare, BarChart3, Heart, CreditCard, ChevronLeft, ChevronRight } from 'lucide-react';
import { Modal } from './Modal';
import { AdminLoginMethods } from './AdminLoginMethods';

export const AdminLayout: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [isLoading, setIsLoading] = useState(true);
  const [stats, setStats] = useState<any>(null);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const { logout } = useAuth();

  const tabs = [
    { name: 'Dashboard', slug: 'overview', icon: <BarChart3 size={18} /> },
    { name: 'Users', slug: 'users', icon: <User size={18} /> },
    { name: 'Messages', slug: 'messages', icon: <MessageSquare size={18} /> },
    { name: 'Revenue', slug: 'revenue', icon: <CreditCard size={18} /> },
    { name: 'Feedback', slug: 'feedback', icon: <Heart size={18} /> },
  ];

  // Derive activeTab from URL search params
  const currentTabSlug = searchParams.get('tab') || 'overview';
  const activeTab = Math.max(0, tabs.findIndex(t => t.slug === currentTabSlug));

  const setActiveTab = (idx: number) => {
    setSearchParams({ tab: tabs[idx].slug }, { replace: true });
  };

  const requestedPage = Number(searchParams.get('page'));
  const page = activeTab === 1 && Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const [refresh, setRefresh] = useState(0);
  const content = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    const originalTitle = document.title;
    document.title = 'Synca Admin';
    return () => { document.title = originalTitle; };
  }, []);

  useEffect(() => {
    let current = true;
    setIsLoading(true);
    setStats(null);
    if (content.current) content.current.scrollTop = 0;
    const requests = [
      () => api.getAdminOverview(),
      () => api.getAdminUsers(page),
      () => api.getAdminMessageStats(),
      () => api.getAdminRevenueStats(),
      () => api.getAdminFeedback(),
    ];
    requests[activeTab]().then(result => {
      if (current) setStats(result);
    }).catch(console.error).finally(() => {
      if (current) setIsLoading(false);
    });
    return () => { current = false; };
  }, [activeTab, page, refresh]);

  const changePage = (next: number) => setSearchParams({ tab: 'users', page: String(next) });
  const userPager = activeTab === 1 && stats?.pageSize && (
    <nav className="admin-user-pager" aria-label="User pages">
      <span role="status">{stats.total ? (stats.page - 1) * stats.pageSize + 1 : 0}–{Math.min(stats.page * stats.pageSize, stats.total)} of {stats.total}</span>
      <button type="button" aria-label="Previous page" disabled={stats.page <= 1} onClick={() => changePage(stats.page - 1)}>
        <ChevronLeft size={16} />
      </button>
      <span>{stats.page} / {Math.max(1, Math.ceil(stats.total / stats.pageSize))}</span>
      <button type="button" aria-label="Next page" disabled={stats.page * stats.pageSize >= stats.total} onClick={() => changePage(stats.page + 1)}>
        <ChevronRight size={16} />
      </button>
    </nav>
  );

  return (
    <div className="admin-layout">
      {showLogoutModal && (
        <Modal 
          title="Sign Out"
          message="Are you sure you want to log out from the Admin Dashboard?"
          confirmText="Confirm"
          cancelText="Cancel"
          onConfirm={logout}
          onCancel={() => setShowLogoutModal(false)}
          destructive
        />
      )}
      <div className="header" style={{ borderBottom: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <img src="/logo.png?v=a2" alt="Logo" style={{ width: '32px', height: '32px', borderRadius: '8px' }} />
          <h1 className="header-title" style={{ fontSize: '18px' }}>Synca Admin</h1>
        </div>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button className="header-btn" onClick={() => setRefresh(value => value + 1)} title="Refresh">
            <RefreshCcw size={18} />
          </button>
          <button className="header-btn" onClick={() => setShowLogoutModal(true)} title="Logout">
            <LogOut size={18} />
          </button>
        </div>
      </div>

      <div className="admin-nav">
        {tabs.map((tab, idx) => (
          <div 
            key={idx} 
            className={`admin-nav-item ${activeTab === idx ? 'active' : ''}`}
            onClick={() => setActiveTab(idx)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {tab.icon}
              <span>{tab.name}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="admin-content" ref={content}>
        {isLoading ? (
          <div style={{ textAlign: 'center', padding: '40px 0', opacity: 0.5 }}>Loading...</div>
        ) : !stats ? (
          <div role="alert">Could not load data. Please refresh.</div>
        ) : (
          <>
            {activeTab === 0 && stats && (
              <div className="tab-pane">
                <div className="admin-stats-grid">
                  <div className="admin-stat-card">
                    <div className="admin-stat-label">Total Users</div>
                    <div className="admin-stat-value">{stats.totalUsers}</div>
                  </div>
                  <div className="admin-stat-card">
                    <div className="admin-stat-label">Total Revenue</div>
                    <div className="admin-stat-value">¥{stats.totalRevenue}</div>
                  </div>
                  <div className="admin-stat-card">
                    <div className="admin-stat-label">Total Todos</div>
                    <div className="admin-stat-value">{stats.totalTodos}</div>
                  </div>
                  <div className="admin-stat-card">
                    <div className="admin-stat-label">Total Feedback</div>
                    <div className="admin-stat-value">{stats.totalFeedback}</div>
                  </div>
                </div>
              </div>
            )}

            {userPager}
            {activeTab === 1 && stats && (
              <div className="admin-table-container">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Plan</th>
                      <th>Todos</th>
                      <th>Registered</th>
                      <th>Last Active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats?.users?.map((u: any) => (
                      <tr key={u.id}>
                        <td>
                          <div className="admin-user-email">
                            <AdminLoginMethods methods={u.loginMethods} />
                            <span>{u.email || 'Anonymous'}</span>
                          </div>
                          <div style={{ fontSize: '11px', opacity: 0.5 }}>{u.id}</div>
                        </td>
                        <td>
                          <span className={`admin-tag ${u.plan !== 'Free' ? 'unlimited' : ''}`}>{u.plan}{u.plan !== 'Free' && ` · ${u.paymentLabel ?? '金额未知'}`}</span>
                        </td>
                        <td>{u.todoCount}</td>
                        <td>{new Date(u.registeredAt).toLocaleDateString()}</td>
                        <td>{new Date(u.lastActive).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {stats?.total > stats?.pageSize && userPager}
            {activeTab === 2 && stats && (
              <div className="tab-pane">
                <h3 style={{ marginBottom: 16, fontSize: 16 }}>Daily Volume (Last 30 Days)</h3>
                <div className="admin-table-container">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Messages</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats?.dailyVolume?.map((d: any) => (
                        <tr key={d.date}>
                          <td>{d.date}</td>
                          <td>{d.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 3 && stats && (
              <div className="tab-pane">
                <h3 style={{ marginBottom: 16, fontSize: 16 }}>Revenue Trends (CNY)</h3>
                <div className="admin-table-container">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats?.dailyRevenue?.map((d: any) => (
                        <tr key={d.date}>
                          <td>{d.date}</td>
                          <td>¥{d.amount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 4 && stats && (
              <div className="admin-table-container">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Content</th>
                      <th>User & Device</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats?.feedbacks?.map((f: any) => (
                      <tr key={f.id}>
                        <td style={{ maxWidth: 300 }}>{f.content}</td>
                        <td>
                          <div style={{ fontWeight: 500 }}>{f.email || f.userEmail}</div>
                          <div style={{ fontSize: '11px', opacity: 0.6 }}>
                            {f.device_model || 'Unknown Device'} · {f.os_version || 'Unknown OS'} · {f.app_version || '?'}
                          </div>
                        </td>
                        <td>{new Date(f.created_at).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
