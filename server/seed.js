import { localAnalyze, cleanManualEmotions, selectMemories } from './analyze.js';

const DEMO = [
  {
    date: '2023-03-12',
    manualEmotions: ['期待', '喜悦'],
    content:
      '今天终于把辞职信发出去了。其实也没想好下一步干嘛，就是觉得再待下去人会发霉。晚上吃了顿火锅，辣得直吸气，开心。以后一定要做点自己真正喜欢的事。',
  },
  {
    date: '2023-06-01',
    manualEmotions: ['喜悦'],
    content:
      '儿童节，给自己买了个小蛋糕。哈哈，室友说我都多大了还过儿童节，我说心态年轻不行吗。最近在学做饭，番茄炒蛋终于不糊了，有点小骄傲。',
  },
  {
    date: '2023-08-19',
    manualEmotions: ['期待', '平静'],
    content:
      '周末骑车去了江边，风很大，吹得人特别清醒。其实一个人待着也挺好的，不用向谁解释。想了很久，我还是想去大城市试试，哪怕撞了南墙。冲冲冲。',
  },
  {
    date: '2023-12-15',
    manualEmotions: ['平静', '期待'],
    content:
      '下雪了！今年第一场。下班路上拍了好多照片，手冻得通红还是舍不得收手机。今年好像没做成什么大事，但认识了几个人很好的朋友，也不算白过。明年会更好吧，一定。',
  },
  {
    date: '2024-02-18',
    manualEmotions: ['疲惫'],
    content:
      '开工第一天，桌上已经堆了一摞需求。有点烦，但又不敢说什么。算了，先把眼前的事做完吧。',
  },
  {
    date: '2024-05-06',
    manualEmotions: ['难过', '疲惫'],
    content:
      '连续第三周加班到十一点。躺在床上突然有点想哭，也不知道在坚持什么。给家里打电话还是说挺好的，别担心。',
  },
  {
    date: '2024-08-23',
    manualEmotions: ['愤怒'],
    content:
      '今天被领导当众说了一顿，明明不是我的锅。很生气，很想当场摔门走人。但是想想房租，还是忍了。以后一定要有底气说不。',
  },
  {
    date: '2024-11-03',
    manualEmotions: ['焦虑', '疲惫'],
    content:
      '很久没写日记了。最近状态很差，总是睡不着，脑子里转来转去都是工作的事。感觉自己在变成一个很无趣的大人。',
  },
  {
    date: '2024-12-15',
    manualEmotions: ['难过', '迷茫'],
    content:
      '又是一年下雪，今年是自己在出租屋看的。煮了碗泡面加蛋，突然想起去年说“明年会更好”。是不是我太天真了？算了，不想了，明天还要早起。',
  },
  {
    date: '2025-01-15',
    manualEmotions: ['平静'],
    content:
      '年初给自己定了三条规矩：不熬夜，不内耗，每周出门一次。今天完成第一条，十二点前躺下了。慢慢来吧。',
  },
  {
    date: '2025-04-12',
    manualEmotions: ['平静', '期待'],
    content:
      '春天来了，楼下那棵树开花了。最近开始重新跑步，三公里，跑到一半想放弃，最后还是咬牙跑完了。其实我好像比自己以为的能扛。',
  },
  {
    date: '2025-07-09',
    manualEmotions: ['感激', '平静'],
    content:
      '试着跟朋友聊了聊之前一直憋着的事，说完轻松很多。原来很多事说出来就没那么可怕。谢谢那个愿意听我废话的人。',
  },
  {
    date: '2025-10-21',
    manualEmotions: ['平静', '满足'],
    content:
      '秋天了。今年没升职，有点失落，但好像也没那么在意了。周末做了顿像样的饭，看了两部老电影。日子平平淡淡的，也挺好。',
  },
  {
    date: '2025-12-15',
    manualEmotions: ['平静', '满足'],
    content:
      '又下雪了。翻到前年今天写的日记，那时候的我大概想不到，两年后我还在这个城市，没有更好也没有更坏。不过现在能平静地坐下来写字了，算进步吧。',
  },
];

export function buildDemoEntries() {
  const built = [];
  for (const item of DEMO) {
    const manualEmotions = cleanManualEmotions(item.manualEmotions);
    const stamp = `${item.date}T13:00:00.000Z`;
    const memories = selectMemories(built, { date: item.date, content: item.content, createdAt: stamp });
    const entry = {
      id: `demo-${item.date}`,
      date: item.date,
      content: item.content,
      manualEmotions,
      aiAnalysis: localAnalyze(item.content, manualEmotions, item.date, memories),
      createdAt: stamp,
      updatedAt: stamp,
      demo: true,
    };
    built.push(entry);
  }
  return built;
}
