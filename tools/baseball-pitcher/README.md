# 投手模型

`apps/baseball-lab/pitcher.bin` 是 3D 實驗室投手丘上的投手，`pitcher.js` 依手臂角度和左右手擺出「球剛離手」的姿勢。

- **人體來源**：[MakeHuman](https://github.com/makehumancommunity/makehuman) 的 base mesh、骨架權重和兩個體型檔。這些素材以 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 釋出，可自由使用。
- **球衣、球帽、腰帶、球鞋、手套**：由 `bake.py` 從人體切出或另外建模。球衣上的字是 `pitcher.js` 畫的，不是任何球隊的標誌。

重新產生：把下列檔案放進同一個資料夾，再執行 `python3 bake.py <資料夾> ../../apps/baseball-lab/pitcher.bin`（需要 numpy、scipy）。

- `makehuman/data/3dobjs/base.obj`
- `makehuman/data/rigs/default_weights.mhw`
- `makehuman/data/targets/macrodetails/universal-male-young-averagemuscle-averageweight.target`
- `makehuman/data/targets/macrodetails/asian-male-young.target`

姿勢是依投球力學的典型樣子擺的示意，不是某位投手的動作量測。出手點和球路計算用的是同一個位置。
