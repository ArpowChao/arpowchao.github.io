# BARREL 全壘打仰角與空氣阻力實驗室：模型說明

入口：`apps/barrel-angle/index.html`（Three.js 3D 日間球場 + 7 種觀察視角 + 2D 仰角與相圖分析）。核心物理模組：`apps/barrel-angle/barrel-physics.js`。

## 座標、界內／界外與輸入

- 空間座標 $(x, y, z)$：$x = d\cos\psi$ 由本壘板指向中外野（公尺，落在本壘後方時 $x \le 0$），$y$ 為離地高度（公尺，擊球點 $x = 0, y = 1.0\text{ m}$），$z = d\sin\psi$ 為橫向偏移（$+z$ 為一壘／右外野側，$-z$ 為三壘／左外野側）。
- **界內區（Fair Territory）与界外區（Foul Territory）**：
  - 界內區為本壘板前方（$d > 0$）且水平噴射角 $|\psi| \le 45^\circ$（左、右外野邊線與兩側黃色界標竿 Foul Poles 之間）的 $90^\circ$ 扇形區域。
  - $|\psi| > 45^\circ$ 為一、三壘側界外球（即便飛行距離超過全壘打牆也算界外長打 `FOUL_HR`）；$d \le 0$ 為本壘板後方界外區（距本壘後方 $18.3\text{ m}$ 設有捕手護網 Backstop）。
- 輸入參數：
  - 打球初速 $v_0$（km/h，對應 Statcast Exit Velocity）
  - 打球仰角 $\theta \in [0^\circ, 90^\circ]$（Launch Angle，完整涵蓋平飛球、飛球與 $60^\circ\text{–}90^\circ$ 沖天炮）
  - 水平方向角 $\psi \in [-65^\circ, +65^\circ]$（Spray Angle，$\pm 45^\circ$ 為左、右外野界線）
  - 後旋轉速 $\text{rpm}$（正值為後旋 Backspin，負值為上旋 Topspin）
  - 空氣阻力係數 $C_D$（預設 $0.398$）
  - 海拔高度 $h$（以國際標準大氣公式計算空氣密度 $\rho(h) = 1.225 (1 - 2.25577\times 10^{-5} h)^{4.25588}\text{ kg/m}^3$）
  - 外野風速 $v_w$（正值為順風，負值為逆風）

## 力與數值積分（RK4）

棒球質量 $m = 0.145\text{ kg}$、半徑 $r = 3.66\text{ cm}$、截面積 $A = \pi r^2$、重力加速度 $g = 9.80665\text{ m/s}^2$。相對風速 $\vec{v}_{\text{rel}} = (v_x - v_w,\, v_y)$，速率 $v_{\text{rel}} = |\vec{v}_{\text{rel}}|$。

1. **二次空氣阻力**：
   $$\vec{F}_D = -\frac{1}{2}\rho A C_D v_{\text{rel}} \vec{v}_{\text{rel}}$$
2. **後旋馬格努斯升力**：
   $$\vec{F}_M = \frac{1}{2}\rho A C_L(S) v_{\text{rel}} (-v_{\text{rel},y},\, +v_{\text{rel},x}), \quad C_L(S) = \frac{S}{0.385 + 2.22 S}, \quad S = \frac{r|\omega|}{v_{\text{rel}}}$$
3. **三模型同場對照**：
   - **真實空氣動力（阻力＋後旋）**：在 $158\text{ km/h}$ 下，$10^\circ \to 83\text{ m} / 2.6\text{ s}$（平飛安打，因後旋升力超越真空的 $72\text{ m}$）、$28^\circ \to 114\text{ m} / 5.0\text{ s}$（全壘打）、$45^\circ \to 103\text{ m} / 6.3\text{ s}$（外野高飛接殺）。
   - **僅空氣阻力（無旋轉）**：無馬格努斯升力，最佳仰角約 $39^\circ\text{–}40^\circ$。
   - **真空無阻力**：理想拋物線，最佳仰角 $45^\circ$（在 $158\text{ km/h}$ 可飛 $197\text{ m}$）。

## 60°～90° 沖天炮與逆向迴旋效應（Paradoxical Pop-Up）

當仰角位於 $60^\circ\text{–}90^\circ$ 時：
- 上升階段 $v_y \gg v_x$，後旋馬格努斯力水平分量 $F_{M,x} \propto -v_y < 0$ 將球推向本壘板後方。
- 由於上升初速（$43.9\text{ m/s}$）顯著大於下降終端速度（約 $28\text{ m/s}$），上升段向後的馬格努斯衝量勝過下降段向前的衝量，使軌跡在最高點產生折返迴圈：約 $83^\circ$ 時球會繞一圈落回本壘板（$x \approx 0$），而 $85^\circ\text{–}90^\circ$ 則會落在本壘後方界外區（$x \approx -7\text{ m} \sim -22\text{ m}$）。

## MLB Statcast Barrel（バレル / 甜蜜區）定義

- 最低初速門檻：$98\text{ mph}$（約 $158\text{ km/h}$），對應仰角範圍 $26^\circ\text{–}30^\circ$（僅 $4^\circ$ 寬）。
- 隨初速提升線性擴張：$100\text{ mph}$（$161\text{ km/h}$）為 $24^\circ\text{–}33^\circ$（$9^\circ$ 寬）；$116+\text{ mph}$（$187\text{ km/h}$）擴張至 $8^\circ\text{–}50^\circ$（$42^\circ$ 寬）。

## 球場切換與同球比較

`barrel-physics.js` 的 `PARKS` 記錄各球場的全壘打牆。`wallAt(park, 方向角)` 回傳該方向的牆距與牆高，`compareParks()` 用同一個揮棒條件算出每座球場的結果。網址加上 `?park=fenway` 可直接開啟指定球場（id 見 `PARKS`）。

- 只有公布的標示點是資料；點與點之間的牆面是內插（`curve` 為平滑弧線、`poly` 為直線段）。芬威與甲骨文中間標示點的方向角、牆高改變的位置是依球場形狀估計。
- 球到牆時低於牆頂會判為 `WALL`（打中全壘打牆），畫面上的球停在牆面；`carryM` 仍是沒有牆時的飛行距離。
- 巨蛋沒有風。庫爾斯球場使用海拔 1600 m，其餘球場以海平面計算。
- 故事模式與「重設」固定使用 110 m 教學標準場。

| 球場 | 左 / 左中 / 中 / 右中 / 右 | 牆高 | 來源 |
|---|---|---|---|
| 臺北大巨蛋 | 335 / – / 400 / – / 335 ft | 3.5 m | [維基百科](https://zh.wikipedia.org/zh-tw/臺北大巨蛋)、[麗台運動報](https://www.ltsports.com.tw/article/166952) |
| 高雄澄清湖 | 328 / – / 400 / – / 328 ft | 約 3.5 m（來源不一致，另有 2.5 m 的說法） | [運動部場館資訊](https://iplay.sports.gov.tw/gyminfo/index/7764)、[麗台運動報](https://www.ltsports.com.tw/article/166952) |
| 臺中洲際 | 325 / 379 / 400 / 379 / 325 ft | 約 2.5 m（報導：比大巨蛋低約 1 m） | [WBC 2023 預覽](https://baseballcontinuum.com/2023/02/13/2023-world-baseball-classic-pool-a-preview-taichung/)、[麗台運動報](https://www.ltsports.com.tw/article/166952) |
| 阪神甲子園 | 95 / 118 / 118 / 118 / 95 m | 約 3.0 m | [球場資料](https://ja.wikid.org/阪神甲子園球場)、[SPAIA](https://spaia.jp/column/baseball/npb/18585) |
| 東京巨蛋 | 100 / 110 / 122 / 110 / 100 m | 4 m | [東京巨蛋官網](https://www.tokyo-dome.co.jp/dome/about/) |
| 明治神宮 | 97.5 / 112.3 / 120 / 112.3 / 97.5 m | 約 3.5 m（未查到官方數字） | [一球速報](https://baseball.omyutech.com/stadiumTop.action?stadiumId=2) |
| 波士頓芬威 | 310 / 379 / 390 / 420（深中右）/ 380 / 302 ft | 37 / 17 / 5 ft | [紅襪隊官網](https://www.mlb.com/redsox/ballpark/facts-figures) |
| 紐約洋基 | 318 / 399 / 408 / 385 / 314 ft | 8.5 → 8 ft | [MLB.com](https://www.mlb.com/news/yankee-stadium-guide-capacity-seating-chart-parking-and-more) |
| 洛杉磯道奇 | 330 / 385 / 395 / 385 / 330 ft | 約 8 ft，邊線附近約 4 ft | [MLB.com](https://www.mlb.com/news/dodger-stadium-guide-capacity-seating-chart-parking-and-more)、[SI](https://www.si.com/mlb/2021/03/24/mlb-outfield-walls-ranked-fenway-park-yankee-stadium) |
| 舊金山甲骨文 | 339 / 354 / 399 / 391 / 415 / 365 / 309 ft | 約 8–10 ft，右外野 24 ft | [Ballpark Digest](https://ballparkdigest.com/2019/12/13/giants-unveil-2020-oracle-park-dimensions/)、[SABR](https://sabr.org/bioproj/park/oracle-park-san-francisco/) |
| 丹佛庫爾斯 | 347 / 390 / 415 / 375 / 350 ft | 約 13 / 8 / 16.5 ft（2016 年加高後；MLB 規則頁仍列 8 / 14 ft） | [MLB.com](https://www.mlb.com/news/coors-field-guide-capacity-seating-chart-parking-and-more)、[Clem's Baseball](https://andrewclem.com/Baseball/CoorsField.html) |

## 真實球場背景與 3D 建模

- `park-photos.js`：每張照片拍攝時的相機位置、朝向與焦距。用照片中看得到的本壘、投手丘、壘包、界外標竿和全壘打牆，對照已知距離反推（最小平方法）。多數控制點誤差在照片寬度的 1% 以內，道奇球場兩側標竿約 2%。
- `park-shell.js`：把照片投影到依該球場牆距建立的立體看台上，因此球路、標竿和距離標示會和照片對齊。照片沒拍到的範圍，用觀眾席材質補上。
- `park-models.js`：各球場的建模特徵（綠色怪物、甲骨文球場牆外海灣、甲子園全泥土內野、巨蛋屋頂等），外形是示意，不是測繪資料。
- 「真實看台」是拍照者的位置，整個畫面都是照片。「高處全景、本壘後方、揮棒近景、追球」使用真實看台加上建模場地；「一壘側面、俯視、全壘打牆」會斜看照片而變形，所以只用建模球場。
- 照片拍攝年份不同，廣告看板、座位和牆面顏色可能與現況不同；牆距以前面的表格為準。

| 照片 | 作者 | 授權 |
|---|---|---|
| [臺北大巨蛋：Interior of Taipei Dome 20231118 02](https://commons.wikimedia.org/wiki/File:Interior_of_Taipei_Dome_20231118_02.jpg) | 臺北市政府 | Attribution |
| [阪神甲子園：Hanshin Koshien Stadium 2007-19](https://commons.wikimedia.org/wiki/File:Hanshin_Koshien_Stadium_2007-19.jpg) | DX Broadrec | CC BY-SA 3.0 |
| [東京巨蛋：TokyoDomeBehindHomePlate](https://commons.wikimedia.org/wiki/File:TokyoDomeBehindHomePlate.JPG) | ClarkSui | CC BY-SA 3.0 |
| [波士頓芬威：Fenway Park02](https://commons.wikimedia.org/wiki/File:Fenway_Park02.jpg) | Bernard Gagnon | CC BY-SA 3.0 |
| [紐約洋基：Yankee Stadium Grandstand Level View](https://commons.wikimedia.org/wiki/File:Yankee_Stadium_Grandstand_Level_View.jpg) | cdelo9032 | CC BY 2.0 |
| [洛杉磯道奇：Dodger Stadium](https://commons.wikimedia.org/wiki/File:Dodger_Stadium.jpg) | Frederick Dennstedt | CC BY-SA 2.0 |
| [舊金山甲骨文：San Francisco - Pac Bell from upper deck behind home-88 (37575489506)](https://commons.wikimedia.org/wiki/File:San_Francisco_-_Pac_Bell_from_upper_deck_behind_home-88_%2837575489506%29.jpg) | Jon Gudorf Photography | CC BY-SA 2.0 |
| [觀眾席材質：Interior of Tokyo Dome 201904g](https://commons.wikimedia.org/wiki/File:Interior_of_Tokyo_Dome_201904g.jpg)（裁切、調色） | 江戸村のとくぞう | CC BY-SA 4.0 |

照片都縮小過，東京巨蛋另裁掉上緣。CC BY-SA 的照片與其修改版本沿用原授權。

## 測試

`node --test tests/barrel-angle.test.js`：驗證 MLB Barrel 門檻與擴張、IG 影片 $10^\circ/28^\circ/45^\circ$ 基準數據、$60^\circ\text{–}90^\circ$ 沖天炮與後旋倒退效應、$0^\circ\text{–}90^\circ$ 三模型最佳仰角偏移，海拔與順逆風影響，以及各球場牆距、打中牆、同球比較與照片對位。
