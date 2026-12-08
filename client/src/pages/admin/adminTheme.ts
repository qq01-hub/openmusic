import type { ThemeConfig } from 'antd';

export const adminTheme: ThemeConfig = {
  token: {
    colorPrimary: '#2563eb',
    colorInfo: '#3b82f6',
    colorSuccess: '#10b981',
    colorWarning: '#f59e0b',
    colorError: '#ef4444',
    colorTextBase: '#0f172a',
    colorBgLayout: '#f1f5f9',
    colorBgContainer: '#ffffff',
    colorBorderSecondary: '#e2e8f0',
    borderRadius: 10,
    borderRadiusLG: 14,
    borderRadiusSM: 8,
    boxShadowSecondary: '0 10px 30px -10px rgba(15, 23, 42, 0.12), 0 4px 12px -4px rgba(15, 23, 42, 0.06)',
    fontFamily: `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif`,
  },
  components: {
    Layout: {
      siderBg: '#ffffff',
      headerBg: 'rgba(255, 255, 255, 0.84)',
      bodyBg: '#f1f5f9',
    },
    Menu: {
      itemSelectedBg: '#eff6ff',
      itemSelectedColor: '#1d4ed8',
      itemHoverBg: '#f8fafc',
      itemBorderRadius: 10,
      itemHeight: 42,
      iconSize: 16,
    },
    Card: {
      headerFontSize: 15,
      borderRadiusLG: 16,
      paddingLG: 20,
    },
    Button: {
      borderRadius: 10,
      defaultShadow: 'none',
      primaryShadow: '0 4px 12px rgba(37, 99, 235, 0.22)',
      dangerShadow: 'none',
    },
    Table: {
      headerBg: '#f8fafc',
      headerColor: '#475569',
      rowHoverBg: '#f8faff',
      cellPaddingBlock: 13,
      cellPaddingInline: 16,
      borderColor: '#eef2f6',
    },
    Tag: {
      borderRadiusSM: 6,
    },
    Modal: {
      borderRadiusLG: 16,
    },
    Input: {
      borderRadius: 10,
    },
    Select: {
      borderRadius: 10,
    },
  },
};
