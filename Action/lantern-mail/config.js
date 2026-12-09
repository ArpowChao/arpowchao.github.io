/**
 * 星空天燈祈願牆（Lantern Wish）設定檔
 * -----------------------------------------------------------
 * 適用：學測／會考／段考加油、畢業祝福、班級新年許願、校慶祈福。
 * gasUrl 留空 '' 為展示＋本機試寫模式；部署 gas/Code.gs 並貼上 /exec 網址即可即時同步。
 */
(function (global) {
  'use strict';

  global.LANTERN_CONFIG = {
    eventTitle: '星空天燈祈願牆',
    eventSubtitle: '點亮暖光天燈・把祝福與願望送上夜空',

    publicUrl: '',
    gasUrl: '',
    pollIntervalMs: 6000,
    autoRotateSec: 9,
    maxBodyLength: 100,

    // 4 色祈願天燈分類
    groups: [
      { id: 'study', name: '學業金榜', color: '#f59e0b', glow: '#fde68a', stamp: '勝' },
      { id: 'peace', name: '平安順心', color: '#e0483e', glow: '#fca5a5', stamp: '安' },
      { id: 'bond', name: '友誼感謝', color: '#ec5b88', glow: '#fbcfe8', stamp: '緣' },
      { id: 'dream', name: '夢想啟航', color: '#2b9eb3', glow: '#a5f3fc', stamp: '夢' }
    ],

    quickTargets: ['全班同學', '給未來的自己', '高三考生', '最感謝的老師'],

    avatars: [
      { id: 'lantern', name: '暖光天燈', tagline: '載著心願緩緩升空' },
      { id: 'cat', name: '招福小貓', tagline: '好運與靈感通通來' },
      { id: 'owl', name: '考神貓頭鷹', tagline: '會的都對、猜的都中' },
      { id: 'star', name: '許願流星', tagline: '照亮接下來的每一步' },
      { id: 'crane', name: '祝福紙鶴', tagline: '摺進滿滿的心意' }
    ],

    demoLetters: [
      {
        id: 'lt-1',
        timestamp: '2026-12-28T20:05:00+08:00',
        group: '學業金榜',
        recipient: '高三全體同學',
        sender: '物理老師',
        avatar: 'owl',
        message: '考場上遇到難題先深呼吸三秒，畫張受力圖冷靜拆解，你們平時累積的實力一定會在那天發光！'
      },
      {
        id: 'lt-2',
        timestamp: '2026-12-28T20:09:00+08:00',
        group: '友誼感謝',
        recipient: '302 每個你',
        sender: '班長小安',
        avatar: 'lantern',
        message: '謝謝這三年一起留晚自習、一起笑到肚子痛的日子，畢業後不管走到哪裡，我們都要繼續當最好的朋友！'
      },
      {
        id: 'lt-3',
        timestamp: '2026-12-28T20:14:00+08:00',
        group: '夢想啟航',
        recipient: '一年後的自己',
        sender: '阿哲',
        avatar: 'star',
        message: '希望一年後的你已經順利考上理想科系，而且依然沒有忘記喜歡動手做實驗、寫程式的那份熱情！'
      },
      {
        id: 'lt-4',
        timestamp: '2026-12-28T20:18:00+08:00',
        group: '平安順心',
        recipient: '家人與所有老師',
        sender: '205 小晴',
        avatar: 'crane',
        message: '願新的一年大家身體健康、每天都能睡飽吃好，少一點焦慮，多一點剛剛好遇見的小幸運。'
      },
      {
        id: 'lt-5',
        timestamp: '2026-12-28T20:22:00+08:00',
        group: '學業金榜',
        recipient: '自然組夥伴們',
        sender: '實驗室小宇',
        avatar: 'cat',
        message: '願所有公式都能穩穩記住、計算都不粗心、畫卡零失誤，大家一起把第一志願帶回家！'
      },
      {
        id: 'lt-6',
        timestamp: '2026-12-28T20:26:00+08:00',
        group: '友誼感謝',
        recipient: '班導師',
        sender: '全班同學',
        avatar: 'lantern',
        message: '謝謝老師總是默默在後面撐著我們，準備宵夜跟鼓勵小卡，這盞最亮的天燈送給最辛苦的老師！'
      },
      {
        id: 'lt-7',
        timestamp: '2026-12-28T20:30:00+08:00',
        group: '夢想啟航',
        recipient: '吉他社學弟妹',
        sender: '高三學姐',
        avatar: 'star',
        message: '成發一定會超級成功的！把你們最喜歡的旋律大聲彈給整個禮堂聽吧！'
      },
      {
        id: 'lt-8',
        timestamp: '2026-12-28T20:35:00+08:00',
        group: '平安順心',
        recipient: '正在努力的你',
        sender: '夜空守望者',
        avatar: 'crane',
        message: '偶爾覺得累也沒關係，抬頭看看這片滿天暖光，你已經走得比想像中更遠、更棒了！'
      }
    ]
  };
})(window);
