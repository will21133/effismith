# Effismith：免费开源的效率分析（DEA）软件

[English](../README.md) · [下载](https://github.com/will21133/effismith/releases/latest)

数据包络分析（DEA）软件，支持 Mac 和 Windows，可以替代 DEAP 2.1、MaxDEA。导入企业、银行、省份、学校、港口的数据，指定投入和产出，就能看到谁有效率、其他单元可以怎样改进、生产率有没有提高、原因是什么。自带 MCP 服务器，可以让 AI 助手一起分析。离线运行，数据不离开你的电脑。

![Effismith：公交公司的效率得分和四年平均效率](images/screenshot.jpg)

## 能做什么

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

## 下载

| | |
|---|---|
| Mac，M1 或更新的芯片 | `Effismith_…_arm64.dmg` |
| Mac，Intel 芯片 | `Effismith_…_x86_64.dmg` |
| Windows 10 / 11 | `Effismith_…_x64-setup.exe` |

安装包没有付费签名。Mac 第一次打开时，请到“系统设置 → 隐私与安全性”点“仍要打开”；Windows 请点“更多信息 → 仍要运行”。

## 该选哪个模型？

| 情况 | 常用选择 |
|---|---|
| 单元能决定投入，产出是给定的（公共服务、公用事业） | 投入导向 |
| 资源固定，希望产出更多 | 产出导向 |
| 单元规模差别大 | BCC，并看规模效率 |
| 有碳排放、废水、不良贷款等 | 含非期望产出的 SBM，或方向距离函数（DDF） |
| 很多单元得分为 1，需要排名 | 超效率 |
| 有多年数据 | Malmquist 指数；考虑碳排放时用 ML 指数（DDF） |
| 各单元外部条件不同 | Tobit 或截断回归、三阶段 DEA |

常用规则：m 个投入、s 个产出时，单元数不少于 max(m × s, 3 × (m + s))。

## 让 AI 助手一起用（MCP）

在软件里点“连接 AI”，复制配置到 Claude 等支持 MCP 的助手。然后可以这样问：

> 用 Effismith 算一下 ~/Downloads/banks.xlsx 里各银行的效率：投入是员工数和网点数，产出是贷款和存款，不良贷款是非期望产出。

> 哪些省份最能节约能源？应该向谁学习？2015 到 2024 年生产率提高了吗？

所有数字都来自 Effismith 的计算引擎，不是语言模型猜的；你在软件里能看到同一个项目并逐项核对。

## 准确性

自动测试用 30 家企业 4 年的面板数据和 R 逐项比较：径向模型和超效率（Benchmarking 包）、SBM、超效率 SBM 和方向距离函数（含非期望产出，用 lpSolve 求解）、Malmquist 指数和 ML 指数、Tobit（AER 包）、随机前沿（frontier 包）和自助法。效率得分一致到 6 位有效数字；Tone（2001、2002）的教科书例题也在测试里。

## 暂不支持

网络 DEA、窗口分析、成本效率、共同前沿。

## 相关工具

同一作者的其他免费开源软件（[网站](https://will21133.github.io/zh/)）：[Plotsmith](https://github.com/will21133/plotsmith)（科研绘图与曲线拟合）、[Semsmith](https://github.com/will21133/semsmith)（结构方程模型）、[Qualsmith](https://github.com/will21133/qualsmith)（访谈与质性编码）、[Powersmith](https://github.com/will21133/powersmith)（样本量与功效）、[DOEsmith](https://github.com/will21133/doesmith)（试验设计与响应面）、[Tidysmith](https://github.com/will21133/tidysmith)（数据清洗）、[Tracesmith](https://github.com/will21133/tracesmith)（从图表图片取数）、[Phylo Studio](https://github.com/will21133/phylo-studio)（系统发育树）。

## 许可

GPL-3.0-or-later。
