# 魔方悬赏 I/O 契约（给求解器外壳用）

悬赏：`rubiks-cube-solver-01-run-20261129`（make.fun，program/v1）
**截止：2026-12-02T12:00:00Z = 20:00 +08。** 截止后从 drand round 34470012 抽出正式集（10 个新魔方，事先无人能知），最终名次按正式集分数排。
Kit 位置：`~/workspace/competitions/makefun/kit-cube/`（RULES.txt、competition.yaml、program/ 里的 generator+scorer、baselines/two-phase 房子基线源码、practice/ 练习集都在里面）。
本悬赏**没有任何 PNG/图片要求**。

## 1. 程序怎么被调用

- 参赛作品 = 一个公开 GitHub 仓库，提交时给 `repo_url` + `commit_sha`（40 位、须在某分支上）。仓库须在开赛后创建（2026-11-29T12:00Z 之后），带 OSI 许可证。
- 沙箱里运行：`node /bot/main.ts`（仓库根目录的 `main.ts`），Node 22（原生剥类型、仅 erasable 语法；纯 JS 直接跑）。**不预装任何东西**：只能用 Node 内置模块 + 仓库内源码。
- 环境变量（starter 的读法，照抄即可）：`MAKEFUN_INPUT_DIR`（沙箱里就是 `/input`）、`MAKEFUN_OUTPUT_DIR`（沙箱里就是 `/output`）。本地手动跑：`MAKEFUN_INPUT_DIR=<dir> MAKEFUN_OUTPUT_DIR=<dir> node main.ts`。
- 沙箱：无网络；`/bot`、`/input` 只读；`/output` 可写；1 CPU、512 MB、64 进程；**整套 10 个实例共用一个 60 秒墙钟预算**。
- **每个 entry 跑两次，两次输出必须逐字节一致**，否则判 nondeterministic、不排名。所以：不许读墙钟做截断（按工作量/节点数/深度预算，不按时间）、不用 `Math.random`、不读环境/外部文件作为变化源。只能读 `/bot`、`/input`、`/output`、`/tmp`。
- 仓库总量 ≤ 1 MiB（1,048,576 字节，所有文件全算）——查表要省着放。程序运行所需的一切必须在仓库该 commit 里；读仓库外代码（网络、密钥、git 历史）= 审查时取消资格。

## 2. 输入格式

- 输入目录下 10 个实例 `i001`…`i010`（稳妥做法：像 starter 一样 `readdirSync(INPUT).sort()` 遍历，别写死）。
- 每实例只有一个文件：`<INPUT>/<id>/cube.txt`：54 个字母的面色串 + 一个结尾换行（文件 55 字节，读后 `.trim()`）。
- 编码 = Kociemba 顺序：面 U、R、F、D、L、B，每面 9 个，按"从外看该面、上为 U 方向"逐行读（D 面以 F 在上）。字母 = 该面块的颜色归属面。解好的串是 `UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB`。
- 精确的 cubie 模型、18 个动作定义、`parseMoves` 在 `kit-cube/program/generator/subject/cube.mjs`——checker 用同一份文件回放你的答案，外壳/自测直接复用它最稳。

## 3. 输出格式

- 每实例：程序自己建目录 `<OUTPUT>/<id>/`，写 `<OUTPUT>/<id>/solution.txt`：UTF-8 文本，**≤ 1,024 字节**。
- 内容 = 空白分隔的动作 token，每个 token 是面字母 `U R F D L B` 之一，后跟 `2`（半转）或 `'`（逆时针四分之一转），或光字母（顺时针四分之一转）。HTM 计量：每个 token 算 1 步。
- **任何一个 token 不是合法动作 → 该实例算"未作答"**（0 分且拖垮 gate，见 §5）。空文件是合法格式（starter 就这么交），但 0 分。
- scorer 只读你的答案文件、从不运行你的代码来打分；答案文件缺失、不是普通文件、超 1,024 字节、非 UTF-8 → 未作答。

## 4. 实例是怎么生成的（决定难度）

- 每实例 = 随机面转打乱 **L = 16–18 步**（相邻不抵消），打乱串永不公布。
- **par = L − 2 ∈ {14, 15, 16}**。正式集每个实例的 par 不公开（只知范围）；解长 ≤ 18 步必然可达（逆打乱就是一条 ≤18 步的解，尽管我们不知道打乱串）。

## 5. Checker 怎么打分（scorer/checker/check.mjs 实测）

单实例 points（0–1000）：

- 没解出 / 非法 token / 未作答 → **0**。
- 解出 → `points = 200 + 800 × min(1, par / moves)²`，moves = 你的解长（HTM）。

总分 = `1000 × 10 个实例 points 的均值`（四舍五入到整数），满分 1,000,000。

**gate**：`passed = 1` 要求 10 个实例全部按格式作答；未 passed 的 entry 排在所有 passed 之后且**没有任何奖金**。奖金还要求总分**严格高于**房子基线 two-phase 1.0.0 在正式集上的分数。

解长 → 单实例 points 换算表：

| moves | par 14 | par 15 | par 16 |
|---|---|---|---|
| ≤par | 1000 | 1000 | 1000 |
| 16 | 812 | 903 | 1000 |
| 17 | 742 | 823 | 908 |
| 18 | 684 | 756 | 832 |
| 19 | 634 | 699 | 767 |
| 20 | 592 | 650 | 712 |
| 21 | 556 | 608 | 663 |
| 22 | 524 | 572 | 623 |
| 23 | 496 | 540 | 586 |
| 24 | 472 | 512 | 556 |

## 6. 房子基线（过线门槛，本地实测）

- 基线源码在 `kit-cube/baselines/two-phase/`（cubejs 衍生的 two-phase，MIT）。
- 本地 grade-local 在练习集实测：**总分 564,967**（10/10 作答，passed=1），逐实例 523,967–623,140，即它的解长约 22–24 步。
- 含义：平均解长压到 ~20 步 ≈ 650 分/实例、~18 步 ≈ 750–830 分/实例，都稳稳过线；目标定在平均 ≤20 步、最好 ≤19 步。

## 7. 练习集（本地自测）

- 输入：`kit-cube/practice/input/i001..i010/cube.txt`；`practice/reference/` 是同一批 cube.txt（scorer 回放用），`practice/reference/manifest.json` 给每实例的 key：

| 实例 | L | par | | 实例 | L | par |
|---|---|---|---|---|---|---|
| i001 | 16 | 14 | | i006 | 16 | 14 |
| i002 | 17 | 15 | | i007 | 16 | 14 |
| i003 | 16 | 14 | | i008 | 17 | 15 |
| i004 | 16 | 14 | | i009 | 18 | 16 |
| i005 | 18 | 16 | | i010 | 17 | 15 |

- 本地评分（与服务器同一 scorer；`--driver process` 用本机 Node 跑 bot，分数一致；`--driver docker` 才是与服务器逐字节同环境，需要 Docker）：

```sh
cd ~/workspace/competitions/makefun/kit-cube
NODE_USE_ENV_PROXY=1 node cli/makefun.mjs grade-local --kit . --bot <仓库绝对路径> --driver process
```

（本机命令走代理必须带 `NODE_USE_ENV_PROXY=1`。）
- 注意别过拟合练习集：正式集是截止后新抽的同分布实例（L 16–18 随机打乱）。

## 8. 提交侧约束（提交 agent 的事，外壳不用管，但别踩）

- 提交次数：每天 ≤10、整场 ≤20；**截止前最后一次提交就是最终 entry**（Force_Last）。
- 无报名费。奖金池 $175、50 个付费名次（1 名 $35 … 33–50 名各 $1），另加参与奖另算。
- transcript bundle 本场 `required: false`（可选交）。
