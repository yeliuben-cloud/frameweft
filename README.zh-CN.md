# FrameWeft

FrameWeft 用于在渲染交付前检查图像序列。它完全在本机运行，不依赖运行时第三方包，同时提供浏览器应用和 Node.js 命令行工具。

[打开单文件应用](https://github.com/yeliuben-cloud/frameweft/releases/latest/download/FrameWeft.html) · [查看 v0.6.0 发布页](https://github.com/yeliuben-cloud/frameweft/releases/tag/v0.6.0) · [English](README.md)

![FrameWeft 序列覆盖预览](preview.svg)

## 检查内容

- 缺帧区间，可设置明确的起始帧和结束帧
- 重复帧号与零字节文件
- 粘贴清单中的补零位数变化与顺序回退
- 非预期步长和范围外编号
- 同一文件夹中的多个镜头，按目录、前缀、后缀和扩展名分组
- CSV 清单、JSON 报告和缺帧列表

默认步长是 1。隔帧渲染可以设置为 2。报告会保留检测到的步长，稀疏序列不会被静默当成完整序列。

## 隐私

FrameWeft 只读取浏览器提供的文件名、相对路径和文件大小。它不会解码像素、上传素材、访问网络或修改原文件。粘贴清单不包含文件大小，因此零字节统计会显示为横线。分享导出报告前，请检查路径中是否含有个人信息。

## 浏览器应用

可以直接打开 index.html，也可以使用发布页中的 FrameWeft.html。发布文件已内嵌 CSS 和 JavaScript，可离线运行。

选择文件适合检查一组文件，选择文件夹会保留相对路径，粘贴清单适合逐行输入名称。选择或拖入单个文件夹时去掉最外层目录名，可直接比较不同名称的两批输出。一次拖入多个目录时保留目录名。时间条会将很长的范围压缩成有限数量的格子，不会展开巨大的缺帧区间。

## Node.js 命令行

支持 Node.js 20 或更新版本。

~~~
node cli.cjs --dir renders --start 1001 --end 1100 --step 1
node cli.cjs --format gaps names.txt
node cli.cjs --format csv names.txt > manifest.csv
node cli.cjs --format json -
node cli.cjs --strict --dir renders
~~~

--strict 在报告包含警告、被忽略名称或错误时返回状态码 1。参数错误和无法读取的 UTF-8 输入返回状态码 2。

## 哪些帧的图层已齐备

展开 **跨图层齐备区间**。内置示例把四组序列一起检查，有 41 帧齐备，最长连续段为 1001–1011。点 1021 可查到灯光层的空文件，输入 1026 可定位重号。

~~~sh
node cli.cjs --dir shot --start 1001 --end 1100 --format coverage > coverage.csv
~~~

一次导入一个镜头。所有识别到的序列都是必需图层，搜索不缩小范围。完全没有文件的图层无法被发现。公用时间轴以指定起点或全组最早帧为准，按步长取到指定终点或最晚帧以内，和各序列单独推算的自动起点相互独立。正式交付建议明确填写起止帧。

- `blocked` 至少一层缺帧，或该层所有副本都是零字节。
- `review` 没有缺失或全空的层，但有重号或大小未知。粘贴的文件名均无法确定大小。
- `ready` 每层恰有一份已知非空文件。仍需人工检查画面内容。

CSV 省略路径，各项数字是每帧受影响的图层数。相邻采样点计数一致时会合为一段，涉及的图层可能不同。输入帧号可查看实际序列名。JSON 的 `coverage` 包含公用时间轴、汇总、区间和最长齐备段，并列时取最早一段。`--format coverage` 下开启 `--strict`，遇到需复查或缺失、全空的帧也返回 1。与前一轮的比较请单独执行。

## 这段镜头可以交剪辑吗

展开示例的**跨图层齐备区间**。剪辑入点 1003、出点 1009，前后各预留两帧，整段齐备。把每端预留改为 3，正片仍齐备，但片头的 1000 在扫描范围外，片尾的 1012 确实缺帧。点**检查 1012**可定位图层。

```sh
node cli.cjs examples/after.txt --cut 1002 1004 --handles 1 --format cut
node cli.cjs --dir shot --cut 1003 1009 --handles 2 --format json --strict
```

入点和出点都包含在内，需与扫描起点及步长对齐。预留数量按每侧的采样帧数计算。例如 `--step 2 --handles 3` 向两端各扩展六个帧号。命令行默认不预留。网页从最长齐备区间中选一段，默认每端最多留两帧。

CSV 按片头预留、正片、片尾预留和状态划分连续区间。仅有文件名时无法确认大小。超出扫描范围的帧标记为 `outside`，请扩大扫描范围后核实。

使用 `--cut` 后，`--strict` 只检查所选正片及预留帧。JSON 保留全局检查结果，`cut.cutReady` 仅代表正片，`cut.ready` 包含两端。请先确认只选择了一个镜头的全部图层。无法推断完全没出现的图层，也不会解码图像。

## 生成补渲清单

展开统计下方的 **补渲清单**。内置示例有 5 个缺失帧号、1 个全部副本均为空的帧号和 1 个需复核的重号。将 **每批最多帧数** 设为 2，区间 1012–1014 会分成 1012–1013 和 1014 两批。点击 **导出补渲 CSV** 可保存全表。

```sh
node cli.cjs examples/after.txt --format plan
node cli.cjs --dir renders --start 1001 --end 1100 --step 2 --format plan --chunk 12 > plan.csv
```

| 操作 | 原因 | 判定 |
| --- | --- | --- |
| `render` | `missing` | 预期帧号没有文件 |
| `render` | `empty` | 这个帧号的所有文件均已确认为零字节 |
| `review` | `duplicate` | 同一帧号有多个副本，且至少一个不为空或大小未知 |

仅 `render` 行计入待补渲帧数。纯文件名清单没有文件大小，不会触发空文件补渲。范围外和偏离步长的编号只在原报告中标出。清单包含本次扫描的全部序列，不受搜索与筛选影响。交接前还应查看原报告中的其他问题。

`first` 和 `last` 为含首尾的帧号，`count` 为按 `step` 实际渲染的帧数。默认合并连续区间。`--chunk N` 只拆分待补渲项，复核项保持原样。启用拆分后，若结果超过 20,000 行会拒绝导出，请增大批次或省略该参数。`--format plan` 用于单次扫描，保留 `--strict` 的退出码规则。工具不会修改文件或提交渲染任务。

## 补渲后还有哪些缺帧

依次将[第一次渲染清单](examples/before.txt)和[补渲清单](examples/after.txt)粘贴到网页，两次都使用 **粘贴清单**。结果应显示匹配 2 组，`glow` 补回 1002–1003 帧，新缺 1005 帧，`matte` 没有变化。点击 **导出变化 CSV** 可保存差异。

```sh
node cli.cjs --compare examples/before.txt examples/after.txt
node cli.cjs --compare examples/before.txt examples/after.txt --format changes > changes.csv
node cli.cjs --compare pass1 --dir pass2 --start 1001 --end 1100 --format json
```

`--compare` 后面是上一次的清单或文件夹。使用 `--dir` 时，两次都按各自根目录下的相对路径匹配。只有一份清单可用 `-` 从标准输入读取。两次检查共用起止范围和步长。留空时各自按已有首尾帧推算。若首帧或尾帧可能缺失，请明确指定范围。

变化 CSV 每行对应一段变化或一组未配对的序列，无变化时只保留表头。新增、移除、帧范围或步长改变的序列写入 JSON 的 `comparison.unmatched`，不计入补回或新增缺帧。`clean` 只反映本次检查，`--strict` 在比较时也会因存在未配对序列而返回 1。补回的帧号仍可能对应空文件，请同时复核本次的空文件和重号。单次检查才可用 `--format csv` 或 `--format gaps`。

## 哪些帧可以尝试从上一版找回

用“选择文件夹”先载入旧目录，再载入新目录。展开“从上次渲染恢复”查看前 8 行，CSV 可导出全部记录。命令行也能检查两个目录或随附的列表。

```sh
node cli.cjs --compare old-pass --dir current-pass --start 1001 --end 1100 --format recovery
node cli.cjs --compare examples/before.txt examples/after.txt --format recovery
```

| 操作 | 含义 |
| --- | --- |
| `candidate` 候选 | 本次缺失或所有副本都为空，上次仅有一份且非空。使用前核对镜头版本、画面、命名和渲染设置。 |
| `render` 重渲 | 上次也缺失，或者旧文件全为空。 |
| `review` 复核 | 旧文件大小未知、旧版有多个可能冲突的副本，或当前重号中可能已有可用副本。 |
| `unpaired` 未比较 | 序列标识或帧范围、步长不同，单列说明，排除在帧数统计之外。 |

随附列表的 1005 帧只有名称，没有大小，只能标为“复核”。当前仅有一个大小未知的文件时按存在处理。比较模式的 JSON 在 `recovery` 中记录计数、明细和跳过的序列。CSV 会转义可能被表格当作公式的路径。分享前检查路径，尤须注意粘贴的绝对路径。程序不复制或覆盖文件，也无法判断画面是否损坏、渲染版本是否兼容。

## 开发

~~~
node --test test.cjs recovery.test.cjs coverage.test.cjs cut.test.cjs
node build.cjs dist/FrameWeft.html
~~~

测试覆盖确定性扫描、带种子的随机对照、十万个文件的输入、命令行行为和可复现的单文件构建。

## 命名规则

扩展名前最后一段数字会作为帧号。目录、这段数字前后的原文以及小写扩展名共同组成序列键。因此 forest_v03.1001.exr 和 forest_v03.1002.exr 会归入同一序列，而 forest_v04 会单独保留。遇到不同的命名规范时，可以先粘贴整理后的名称清单。

## 研究笔记

项目范围参考了 [fileseq](https://github.com/justinfx/fileseq) 和 [DJV issue #489](https://github.com/grizzlypeak3d/DJV/issues/489)。FrameWeft 是交付检查工具，不替代播放器或渲染管理器。

## 许可证

MIT
