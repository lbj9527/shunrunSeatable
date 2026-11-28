// 数据源表名
export const TABLE_NAME = '订单管理';

// 分页与刷新参数
export const ROW_FETCH_LIMIT = 200;
export const PAGE_SIZE = 25;
export const REFRESH_INTERVAL = 30000;

// 明细字段（按展示顺序）。索引含义会参与行渲染逻辑，请勿随意调整顺序。
export const FIELDS = ['订单状态', '产品名称', '颜色', '材质', '数量', '昨日产量', '已打数量', '未打数量'];

// 除 FIELDS 以外仍需读取的列
export const COLUMN_NAMES = {
  ORDER_NO: '订单',
  CATEGORY: '类别',
  ORDER_DATE: '下单日期',
  DELIVERY_DATE: '交货期',
  HOURLY_OUTPUT: '每小时产量',
  REPORT: '报工入库',
};

// 表格可见列（含派生列）
export const TABLE_COLUMNS = ['订单号', '类型', '订单状态', '产品名称', '已打数量/计划数量', '昨日产量', '未打数量', '交货日期', '生产预估'];

// 右对齐的数值列
export const NUMERIC_COLUMNS = new Set(['已打数量/计划数量', '昨日产量', '未打数量']);

// 必显列，不允许隐藏
export const REQUIRED_COLUMNS = new Set(['订单号', '产品名称', '已打数量/计划数量']);

// 顶部统计卡片：types 为空表示汇总所有类别
export const CARD_SPECS = [
  { title: '订单数量', types: [] },
  ...['管子', '盖子', '开关', '螺帽', '拉杆', '软六'].map(name => ({ title: name + '数量', types: ['水龙头/' + name] })),
  { title: '其他数量', types: ['水龙头/其他', '洁具'] },
];

// localStorage 键前缀（按页面路径区分）
export const STORAGE_PREFIX = 'seatable:订单生产看板:显示列:v1:';

export const MESSAGES = {
  NO_PERMISSION: '页面缺少读取订单管理表的权限，请联系应用管理员在页面设置中开启读取权限。',
  BAD_REQUEST: '读取请求未被接受，请检查页面的订单管理表配置。',
  MISSING_FIELDS: '部分展示字段不可用，请联系管理员检查字段名称与读取权限。',
  LOAD_FAILED: '无法读取订单，请检查网络连接，或点击“刷新数据”重试。',
  SYNC_LABEL: '只读看板 · 每 30 秒自动刷新',
};
