# The World in One Page — 27 November 2026

[![make.fun · news-image-20261127](https://make.fun/badge/news-image-20261127.svg)](https://make.fun/bounty/news-image-20261127?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261127)
[![rank](https://make.fun/badge/news-image-20261127/Kiowayyy2109/makefun-news-image-20261127/rank.svg)](https://make.fun/bounty/news-image-20261127/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261127)
[![reward](https://make.fun/badge/news-image-20261127/Kiowayyy2109/makefun-news-image-20261127/reward.svg)](https://make.fun/bounty/news-image-20261127?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261127)

A one-page newspaper summing up the world news of Friday, 27 November 2026: U.S. forces disable the blockade-runner Pacific Archer in the Gulf of Oman while Italy and Kuwait blame Iran for a fatal drone strike (Tehran denies it), Ukraine offers a Black Sea ceasefire, the EU budget summit deadlocks over a $223B cut and the €45B Ukraine loan, Spain's midterm campaign closes with Vox surging, New Zealand's coalition falls short at 65 of 130 seats, Black Friday spending defies inflation, and strikes continue in Gaza despite the ceasefire — with oil climbing as OPEC meets and Belgium opening Europe's largest satellite plant in the ticker.

Drawn entirely in code by `main.ts` (Node 22 standard library only — a hand-made 5×7 bitmap font, shape primitives, a supersampled canvas, and its own PNG encoder). No network, no fonts, no image libraries, no stored picture: the program draws the front page from scratch on every run.

Bounty: https://make.fun/c/news-image-20261127

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Writes `out/entry.png` (1024×1024, about 30 KB, deterministic — two runs produce byte-identical output, sha256 printed on stderr).
