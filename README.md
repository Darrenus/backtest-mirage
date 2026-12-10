# 回测幻境 · Backtest Mirage

> 回测曲线越漂亮，实盘越危险？一个把「回测陷阱」藏进规则里的量化小游戏。

![demo](docs/demo.gif)

[English](#english) · 用 [Game-Anything](https://github.com/HKUDS/Game-Anything) 搭建 · MIT License

## 玩法

1. 在「策略控制台」调一个动量策略：回看窗口、持仓数、调仓频率。
2. 点「跑回测」（消耗研究点），看净值曲线、年化、夏普。
3. 拿回测去找投资人老周募资：**夏普越高，投得越多**（最多 3000 万）。
4. 上线实盘，逐季揭晓。一年后要 **赚够 50 万**，并且 **实盘年化不低于回测承诺的 70%**，否则清盘。
5. 结算页把「回测 → 实盘」的落差拆解到四个来源。

## 藏在规则里的四个坑

| 控制台开关 | 对应概念 | 实盘里会发生什么 |
| --- | --- | --- |
| 用当天收盘价算信号，当天成交 | 未来函数（look-ahead bias） | 实盘不可能提前知道收盘价，只能次日成交 |
| 股票池只用现在还活着的股票 | 幸存者偏差（survivorship bias） | 未来会暴雷退市的股票照样会被你买到 |
| 计入手续费和滑点（关掉） | 交易成本 | 实盘永远要付，换手越高越痛 |
| 择时过滤器 + 自动调参（576 种组合） | 过拟合（overfitting） | 在同一段历史上挑出的最优参数多半是噪声；可开「留出 30% 验证」识破 |

这里不是问答题，所有数字都来自真实模拟：40 只股票的因子模型、持续但很弱的个股漂移（真实存在的动量优势）、随机暴雷退市，以及按换手计的交易成本。

## 本地运行

纯静态页面，没有构建步骤：

```sh
cd game && python3 -m http.server 8000
# 打开 http://localhost:8000/?seed=4      （?lang=en 切英文，?seed= 固定市场）
```

如果装了 Game-Anything，也可以 `npx ga serve .`、`npx ga verify .`。

## 目录

- `game/rules.js` 纯规则：市场生成、回测引擎、实盘、落差拆解（无 DOM、无随机副作用，可确定性回放）
- `game/main.js` 画面与交互（Canvas）
- `game/i18n/` 中英文文案
- `agents/informed.mjs` 一个"老实做法"的基线智能体
- `design/knowledge.json` 每条规则对应的文献来源
- `requirements.json` 可自动检查的需求合同

## English

**Backtest Mirage** is a small browser strategy game about backtest traps. Tune a momentum strategy, run backtests, and raise money from an investor who pays more for a higher Sharpe ratio, but liquidates you if live returns miss 70% of what the backtest promised. Look-ahead bias, survivorship bias, ignored trading costs and overfitting are real switches in the backtest engine; the live year always trades tomorrow, always pays costs and never sees the future. The settlement screen decomposes the backtest-to-live gap into those four sources.

Run `game/index.html` from any static server. Add `?lang=en` for English.

## 致谢 / Credits

Built with the [Game-Anything](https://github.com/HKUDS/Game-Anything) plain engine starter (MIT). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
