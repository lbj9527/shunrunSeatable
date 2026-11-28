# 订单生产看板 (SeaTable HTML page)

在 SeaTable 通用应用中嵌入的自定义 HTML 页面，以只读看板形式展示「订单管理」表的订单生产进度：数量汇总卡片、状态/类别/日期/关键词筛选、按下单日期分组的明细表、生产预估与分页，并每 30 秒自动刷新。

原经典模式（单文件）版本已重构为 ESM 模块化版本，代码位于 `src/esm`。

## Required table

### 订单管理

必需字段：

| Name       | Type          | Description                                  |
| ---------- | ------------- | -------------------------------------------- |
| 订单       | text          | 订单号（参与搜索）                            |
| 类别       | single-select | 产品类别，如 `水龙头/管子`                    |
| 订单状态   | single-select | 取值需包含 `已完成` / `未完成`               |
| 产品名称   | text          | 产品名称                                      |
| 颜色       | text          | 颜色                                          |
| 材质       | text          | 材质                                          |
| 数量       | number        | 计划数量                                      |
| 昨日产量   | number        | 昨日产量                                      |
| 已打数量   | number        | 已打数量                                      |
| 未打数量   | number        | 未打数量（当前不展示，但需存在）              |
| 报工入库   | link          | 关联报工记录；为空时已打数量按 0 计           |
| 下单日期   | date          | 用于分组、排序与时间筛选                      |

可选字段（仅影响「生产预估」列，缺失时显示无法估算）：

| Name       | Type   | Description                    |
| ---------- | ------ | ------------------------------ |
| 交货期     | date   | 生产截止日期                   |
| 每小时产量 | number | 单机每小时产量，用于估算工时   |

字段名需与上表完全一致，否则页面会提示「部分展示字段不可用」。

## Development

1. Install dependencies

```bash
npm install
```

2. Add `/src/setting.js` (optional)。参考 `src/setting.template.js`：

```js
export default {
  server: `http://localhost:${process.env.VITE_DEV_PORT}${(process.env.PROXY_PATH || "").replace(/\/+$/, "")}/`,
  appUuid: "",
  accountToken: "",
  pageId: "", // create an html page in universal app first
};
```

3. Add `.env.local` (optional)

4. Run the following command to start the development server

```bash
npm run dev
```

## Build page

1. Update the version in `package.json`

2. Run the following command to build the page

```bash
npm run build-page
```

3. The page is built in `page-zip` directory，上传该 zip 到通用应用的 HTML 页面即可。
