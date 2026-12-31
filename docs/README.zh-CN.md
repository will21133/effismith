# Effismith：DEA 数据包络分析

哪些银行、医院、学校或地区用同样的投入做得更多？其他单位能向它们学什么？这就是数据包络分析（DEA）。Effismith 用一张表格就能算，免费，打开网页就能用，也有 Mac、Windows 和 Linux 版。

[**在线使用**](https://will21133.github.io/effismith/online/?lang=zh) · [**下载**](https://github.com/will21133/effismith/releases/latest) · [数字是怎么核对的](https://will21133.github.io/zh/checks/) · [English](../README.md)

![设置各列的角色、公交公司的效率得分、某家公司可以怎么改进、生产率变化，以及论文用的文字](images/demo-zh.gif)

很多课程还在用 DEAP 2.1 教 DEA：数据存成文本，手写指令文件，运行后去翻结果。DEAP 免费，算 CCR、BCC 和 Malmquist 指数没有问题，但做不了 SBM、超效率和碳排放这类非期望产出，能做的软件往往要付费。

在这里，导入表格，指定哪些列是投入、哪些是产出，再选模型就行。

## 该选哪个模型

| 情况 | 常用选择 |
|---|---|
| 投入可以调整，产出是给定的 | 投入导向 |
| 资源固定，希望产出更多 | 产出导向 |
| 单元规模差别大 | BCC，并看规模效率 |
| 有碳排放、废水、不良贷款 | 含非期望产出的 SBM，或方向距离函数 |
| 得分为 1 的太多 | 超效率 |
| 有多年数据 | Malmquist 指数；考虑排放时用 ML 指数 |
| 各单元外部条件不同 | Tobit、截断回归、三阶段 DEA |

## 看着漂亮、其实有问题的结果

- **一半单元得分为 1**：指标太多、单元太少。常用规则要求单元数不少于 max(m × s, 3 × (m + s))，不够时软件会提醒。
- **第二阶段什么都显著**：同一个省的十年数据，不等于十个独立的省。标准误默认按单元聚类，可以关掉。
- **三阶段 DEA 几乎没调整**：γ 接近 1 时，运气和管理水平分不开，调整没有多大意义。软件会直说，不会给你一张看起来很有把握的表。

## 和 R 对照过

用 30 家企业的面板数据，得分和 `Benchmarking`、`lpSolve`、`AER`、`frontier` 等包一致到 6 位有效数字，也包含 Tone 的教科书例题。还没有直接和 DEAP 对过数。

**暂时做不了**：网络 DEA、窗口分析、共同前沿、成本效率。需要的话请用 MaxDEA 或 R。

## 安装

在[下载页](https://github.com/will21133/effismith/releases/latest)选文件：M 系列芯片的 Mac 用 `arm64.dmg`，Intel 的 Mac 用 `x86_64.dmg`，Windows 10 / 11 用 `x64-setup.exe`。Linux 有 `.deb`（Ubuntu 22.04 或更新）和 `.AppImage`。

第一次打开时系统会警告，因为我没有买开发者证书。Mac 请到“系统设置 → 隐私与安全性”点“仍要打开”；Windows 点“更多信息 → 仍要运行”。安装包由 [GitHub Actions](https://github.com/will21133/effismith/actions) 用这里的代码公开构建。不用联网，不用注册。只有在你让它检查新版本时才会联网，向 GitHub 问一下版本号，别的什么都不发。

## 配合 AI 助手

如果你在用 Claude 这类支持 MCP 的助手，它可以帮你讨论指标和模型、运行、解释某个单元。得分由 Effismith 计算，不是语言模型猜的。[怎么连接](ai-assistants.zh-CN.md)。不用 AI 也不影响任何功能。



<details>
<summary><b>完整功能清单</b></summary>

- **模型**：CCR（规模报酬不变）、BCC（规模报酬可变）、非递增、非递减；投入导向、产出导向；**SBM**（含非导向）；**非期望产出**（碳排放、不良贷款等）；**方向距离函数（DDF）**，可选弱可处置或强可处置，高排放单元只因假设而“有效”时会提醒；**超效率**，用来给有效单元排名。
- **分解**：综合技术效率 = 纯技术效率 × 规模效率，并判断规模报酬递增、不变还是递减。
- **改进方向**：每个单元的目标值、松弛、参考单元，以及前沿面图。
- **面板数据**：**Malmquist 指数**、**Malmquist–Luenberger（ML）指数**（DDF 加非期望产出）及其分解（技术效率变化、技术进步、纯技术效率变化、规模效率变化）；相邻时期或全局前沿。
- **影响因素**：**Tobit** 回归、**截断回归 + 自助法**（Simar 和 Wilson，2007）或最小二乘；**三阶段 DEA**（Fried 等，2002），第二阶段用随机前沿（SFA）回归。面板数据默认按单元聚类标准误。
- **可靠程度**：平滑自助法（Simar 和 Wilson，1998），给出偏差校正得分和区间。
- **模型比较**：把常用模型并排放在一起，给出秩相关和排名变化最大的单元，看结论是否取决于模型。
- **数据更正**：警告可以直接跳到对应的行；可以更正数值，或注明原因后剔除，报告会如实写出。
- **数据检查**：单位弄错、单元太少、负值、缺失、0 值、投入与产出负相关、超效率无解等，用大白话说明。
- **写论文用**：自动填好数字的文字、Word 报告（三线表、图和参考文献）、Excel、CSV、PNG/SVG 图，以及可复现结果的 R 脚本。

数据支持 Excel、CSV、SPSS。界面有中文和英文。

</details>

## 从源码运行

需要 Node.js 22.18 或更新版本。

```bash
git clone https://github.com/will21133/effismith.git
cd effismith && npm install
npm run app     # 在浏览器里打开
npm test
```

## 怎么做出来的

我是学生，开发时大量借助了 AI 编程工具，提交记录里都看得到。得分都和 R 对照测试，不靠“相信我”。

## 相关工具

同一作者的其他免费开源软件（[网站](https://will21133.github.io/zh/)）：[Plotsmith](https://github.com/will21133/plotsmith)（科研绘图与曲线拟合）、[Semsmith](https://github.com/will21133/semsmith)（结构方程模型）、[Qualsmith](https://github.com/will21133/qualsmith)（访谈与质性编码）、[Powersmith](https://github.com/will21133/powersmith)（样本量与功效）、[DOEsmith](https://github.com/will21133/doesmith)（试验设计与响应面）、[Tidysmith](https://github.com/will21133/tidysmith)（数据清洗）、[Tracesmith](https://github.com/will21133/tracesmith)（从图表图片取数）、[Phylo Studio](https://github.com/will21133/phylo-studio)（系统发育树）。

## 许可证

[GPL-3.0](../LICENSE)。引用请用[这个文件](../CITATION.cff)。
