/**
 * 聖誕雪橇小卡牆（Christmas Sleigh Mail）設定檔
 * -----------------------------------------------------------
 * 1. gasUrl 留空 '' 時，自動進入「展示＋本機試寫模式」，可立即體驗
 *    聖誕老人雪橇進場、打開小卡、投入煙囪、雪橇飛離與可愛雪人互動！
 * 2. 部署 gas/Code.gs 後，將 /exec 網址貼到 gasUrl（或在右上角點擊連線徽章設定），
 *    就能讓老師與全班同學即時掃碼互寄聖誕小卡！
 */
(function (global) {
  'use strict';

  global.CHRISTMAS_CONFIG = {
    eventTitle: '聖誕雪橇小卡牆',
    eventSubtitle: '老師與同學的暖心聖誕傳情・雪橇直送煙囪',

    // 留空自動使用目前網址
    publicUrl: '',

    // 貼上 Google Apps Script Web App 部署網址（以 /exec 結尾），留空為展示模式
    gasUrl: 'https://script.google.com/macros/s/AKfycbznMPw-kJlvkEk3r_Dnyk-CQz0j4hr92lQhPjwjOWP3qryyu1baWR2TlXI20T_H716B/exec',

    // 大螢幕背景輪詢間隔（毫秒）
    pollIntervalMs: 6000,

    // 自動輪播時每張小卡停留秒數
    autoRotateSec: 9,

    // 單張小卡最大字數
    maxBodyLength: 120,

    // 卡片分類（老師給學生、同學互寄、匿名小天使、給全班）
    groups: [
      { id: 'teacher', name: '老師的悄悄話', color: '#d9383a', stamp: '師', ribbon: '#f5b942' },
      { id: 'student', name: '給同學的祝福', color: '#1b8a5a', stamp: '友', ribbon: '#e85d5d' },
      { id: 'angel', name: '匿名小天使', color: '#d98a16', stamp: '星', ribbon: '#d9383a' },
      { id: 'class', name: '給全班大家', color: '#2b6cb0', stamp: '雪', ribbon: '#f5b942' }
    ],

    // 寫信頁快捷收件人建議
    quickRecipients: ['全班同學', '班導師', '最罩的組員', '坐我旁邊的你'],

    // 5 種可愛聖誕角色頭像
    avatars: [
      { id: 'santa', name: '聖誕老公公', tagline: '駕著雪橇準時送進煙囪！' },
      { id: 'reindeer', name: '紅鼻麋鹿', tagline: '紅鼻子在雪夜裡最閃亮' },
      { id: 'snowman', name: '圍巾雪人', tagline: '雖然很冷但心暖呼呼的' },
      { id: 'gingerbread', name: '微笑薑餅人', tagline: '剛出爐還帶著肉桂香氣' },
      { id: 'penguin', name: '聖誕小企鵝', tagline: '搖搖擺擺把祝福送到你身邊' }
    ],

    // 展示用示範聖誕小卡（含老師寫給不同學生 & 學生寫給某某某）
    demoLetters: [
      {
        id: 'xmas-1',
        timestamp: '2026-12-24T19:05:00+08:00',
        group: '老師的悄悄話',
        recipient: '302 林小明',
        sender: '物理老師',
        avatar: 'santa',
        message: '小明，這學期看到你每次實驗都主動幫組員檢查電路，還把筆記整理得超清楚！聖誕快樂，繼續保持那雙好奇發亮的眼睛喔！'
      },
      {
        id: 'xmas-2',
        timestamp: '2026-12-24T19:08:00+08:00',
        group: '老師的悄悄話',
        recipient: '302 陳小晴',
        sender: '班導師',
        avatar: 'snowman',
        message: '小晴謝謝你這學期總是默默把班上佈置得這麼溫馨，壓力大的時候記得深呼吸，老師永遠支持你，Merry Christmas！'
      },
      {
        id: 'xmas-3',
        timestamp: '2026-12-24T19:12:00+08:00',
        group: '給同學的祝福',
        recipient: '阿翰',
        sender: '同桌小宇',
        avatar: 'reindeer',
        message: '阿翰！謝謝你每次段考前都不厭其煩教我算微積分跟力學，明年一起考上理想的目標，聖誕交換禮物記得抽到我的！'
      },
      {
        id: 'xmas-4',
        timestamp: '2026-12-24T19:16:00+08:00',
        group: '匿名小天使',
        recipient: '愛笑的 15 號',
        sender: '神祕小天使',
        avatar: 'gingerbread',
        message: '每天早上聽到你的笑聲都會覺得今天又是很棒的一天！抽屜裡有偷放一顆薄荷糖，祝你平安夜超開心！'
      },
      {
        id: 'xmas-5',
        timestamp: '2026-12-24T19:20:00+08:00',
        group: '老師的悄悄話',
        recipient: '302 張子豪',
        sender: '物理老師',
        avatar: 'santa',
        message: '子豪，上次你提出的棒球旋轉軌跡問題超有深度！別怕問「看起來很傻的問題」，真正的科學家都是從那裡開始的！'
      },
      {
        id: 'xmas-6',
        timestamp: '2026-12-24T19:24:00+08:00',
        group: '給同學的祝福',
        recipient: '物理老師',
        sender: '302 全體學生',
        avatar: 'penguin',
        message: '老師聖誕快樂！謝謝老師寫了這麼多互動網頁讓我們玩著學物理，祝老師平安夜不用改考卷、天天開心！'
      },
      {
        id: 'xmas-7',
        timestamp: '2026-12-24T19:28:00+08:00',
        group: '給全班大家',
        recipient: '302 全班同學',
        sender: '副班長',
        avatar: 'snowman',
        message: '不管是運動會大隊接力還是專題發表，跟大家在一起的每個瞬間都超值得收藏！願我們這個冬天都被滿滿的幸福包圍 ❄️'
      },
      {
        id: 'xmas-8',
        timestamp: '2026-12-24T19:33:00+08:00',
        group: '給同學的祝福',
        recipient: '小芸',
        sender: '社團好夥伴',
        avatar: 'gingerbread',
        message: '謝謝你上次借我外套還陪我練簡報到放學！你超棒的，聖誕節快樂，放假一定要約去吃草莓鬆餅！'
      },
      {
        id: 'xmas-9',
        timestamp: '2026-12-24T19:38:00+08:00',
        group: '老師的悄悄話',
        recipient: '302 黃郁婷',
        sender: '英文老師',
        avatar: 'reindeer',
        message: 'Your presentation last week was truly sparkling! Keep believing in your own voice. Wishing you a cozy, joyful Christmas!'
      },
      {
        id: 'xmas-10',
        timestamp: '2026-12-24T19:42:00+08:00',
        group: '匿名小天使',
        recipient: '後排靠窗的吉他手',
        sender: '冬夜小雪人',
        avatar: 'penguin',
        message: '午休聽你輕輕彈聖誕歌超級療癒！希望聖誕老人今年送你一把夢想中的好吉他 🎸✨'
      }
    ]
  };
})(window);
