import argparse
import json
import os
import random
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
BRIDGE_HUB_URL = os.environ.get("GEMINI_BRIDGE_HUB_URL", "http://127.0.0.1:18765")
BRIDGE_HUB_SCRIPT = Path(
    r"C:\Users\azhi\.gemini\antigravity\scratch\edge-gemini-bridge\server\bridge_hub.py"
)
VERSION = "2.2.0"
DEFAULT_PORT = 8791
DEFAULT_MAX_TURNS = 5

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


# ============================================================
# 1. Core World Data: Narrators (3), Talents (24), Scenarios (6)
# ============================================================

NARRATORS = [
    {
        "id": "laplace",
        "name": "拉普拉斯",
        "display_name": "混沌观测者·拉普拉斯",
        "role": "冷面纪录片解说",
        "theme_color": "#22d3ee",
        "style_tag": "一本正经科学解说",
        "persona_prompt": (
            "你扮演「混沌观测者·拉普拉斯」，用 BBC 纪录片叠加量子物理学与社会学的冷静学术口吻，"
            "一本正经地解说极其离谱的日常连锁反应，越荒诞越显得庄严精密，偶尔冒出一句冷幽默。"
        ),
        "openers": [
            "观测记录显示，初始微小扰动已突破临界阈值。",
            "从非线性动力学视角看，该举动堪称教科书级的相变诱因。",
            "混沌系统并未惩罚鲁莽者，它只是将熵增精确投递给了在场每一个人。",
            "注意，这个看似随意的变量，刚刚悄然改写了本街区的概率分布。",
        ],
        "closers": [
            "蝴蝶已振翅，剩下的交给大气环流与人类面子工程。",
            "实验数据非常漂亮，虽然当事人本人可能不太想签知情同意书。",
            "物理定律全程保持沉默，并默默为这场闹剧记下了误差棒。",
        ],
    },
    {
        "id": "old_k",
        "name": "老克",
        "display_name": "荒诞跑团团长·老克",
        "role": "毒舌 TRPG 主持人",
        "theme_color": "#f59e0b",
        "style_tag": "热血抛梗毒舌吐槽",
        "persona_prompt": (
            "你扮演「荒诞跑团团长·老克」，是身经百战的毒舌桌游跑团 DM，说话生动接地气、爱接梗，"
            "大成功时会拍案叫绝疯狂吹捧，大翻车时会幸灾乐祸地递上社死大礼包。"
        ),
        "openers": [
            "好家伙，我在骰塔后面茶都喷出来了！你管这叫正常人操作？",
            "骰子落地那一刻，整个跑团桌瞬间安静了三秒——",
            "我本来只准备了常规剧本，谁让你这么卡 Bug 的啊！",
            "拍桌子！作为 DM 我必须承认，这一手我写大纲时真没敢想。",
        ],
        "closers": [
            "行吧，下一幕的锅你自己背，反正爆米花我已经备好了。",
            "记住，在这个团里，离谱往往比聪明更好使。",
            "你这脑洞要是去当编剧，审片老师能连夜改行。",
        ],
    },
    {
        "id": "moira",
        "name": "莫伊拉",
        "display_name": "宿命占星魔女·莫伊拉",
        "role": "星界戏剧咏叹官",
        "theme_color": "#a855f7",
        "style_tag": "中二史诗戏剧感",
        "persona_prompt": (
            "你扮演「宿命占星魔女·莫伊拉」，说话充满星辰、命运丝线与剧场咏叹调的戏剧张力，"
            "哪怕只是泼了杯冰美式或发错一条语音，也能被你升华成改写世界线的宏大契约。"
        ),
        "openers": [
            "星盘在刹那间剧烈震颤！一缕金红色的因果丝线已悄然崩断——",
            "听啊，宿命的铜钟为这荒诞的一击敲响了余音。",
            "塔罗逆位的微光映照出令人窒息的转折，连月亮都忍不住探头围观。",
            "凡人的一念之差，在星界档案里往往刻写着最喧哗的诗篇。",
        ],
        "closers": [
            "命运从不偏爱循规蹈矩的旅人，愿星光庇护你接下来的体面。",
            "下一章的帷幕已然拉起，请握紧你的荒诞权杖继续前行。",
            "水晶球雾气散去，我只能说：这场好戏连神明都舍不得快进。",
        ],
    },
]
NARRATORS_BY_ID = {n["id"]: n for n in NARRATORS}


TALENTS = [
    {
        "id": "pigeon_whisperer",
        "name": "鸽语十级学者",
        "rarity": "SSR",
        "category": "bird",
        "desc": "能听懂鸟类加密八卦，全市鸽子视你为地下情报头子，关键时刻摇人极稳。",
        "keywords": ["鸽", "鸟", "飞", "羽毛", "哨", "叫", "喂", "咕咕", "窗台", "公园", "情报", "天上"],
        "dice_bonus": 4,
        "effect_flavors": [
            "三只原本在空调外机摸鱼的白鸽突然对上暗号，排成箭头矩阵直指关键人物的隐藏口袋。",
            "你发出的那声低沉咕咕腔瞬间唤醒了方圆两百米的禽类情报网，空中盘旋起一片肃杀的灰影。",
            "一只戴着疑似退休勋章的老灰鸽扑棱棱落地，反手把一条绝密八卦叼到了全场最显眼的位置。",
        ],
        "suggestion": "吹个口哨发动「鸽语十级学者」，让附近的鸟群替你传递假情报或叼走关键证据",
    },
    {
        "id": "thursday_chosen",
        "name": "周四天命之子",
        "rarity": "SSR",
        "category": "time",
        "desc": "只要把事情扯上“周四 / 星期四 / V我50 / 炸鸡”，离谱操作必获宇宙偏爱。",
        "keywords": ["周四", "星期四", "v我50", "V我50", "50", "疯狂", "炸鸡", "肯德基", "星期", "发疯", "请客", "转钱"],
        "dice_bonus": 4,
        "effect_flavors": [
            "冥冥中的星期四能量场骤然张开，在场所有人的大脑仿佛被植入了一句魔性的「V我50」条件反射。",
            "日历指针在量子层面微微一抖，宇宙默认此刻进入疯狂周四特别豁免时段，离谱指数瞬间翻倍。",
            "空气中凭空飘起一股刚出锅的脆皮炸鸡幻香，严肃的对峙氛围当场被一种集体嘴馋的默契击穿。",
        ],
        "suggestion": "一本正经宣布今天其实是疯狂星期四，借用「周四天命之子」向对方索要50元和平经费",
    },
    {
        "id": "poker_bluff",
        "name": "一本正经胡说八道",
        "rarity": "SSR",
        "category": "bluff",
        "desc": "越荒谬的借口听起来越像绝密档案，权威人士和吃瓜群众极易被你唬住。",
        "keywords": ["演", "编", "借口", "绝密", "卧底", "任务", "机密", "领导", "测试", "其实", "我是", "剧本", "唬", "骗", "忽悠"],
        "dice_bonus": 4,
        "effect_flavors": [
            "你眼神坚定得像刚领完国家勋章，一句离谱鬼话在压低嗓音后竟散发出令人膝盖发软的权威气场。",
            "对方大脑 CPU 瞬间过载，在『这人是不是疯了』和『难道他真是总部特派员』之间果断选了后者。",
            "周围人纷纷交换起恍然大悟的眼神，甚至自发开始替你的漏洞脑补出三层严丝合缝的阴谋论。",
        ],
        "suggestion": "压低嗓音启动「一本正经胡说八道」，声称眼前混乱其实是绝密压力测试",
    },
    {
        "id": "time_noodle",
        "name": "泡面时间领主",
        "rarity": "SR",
        "category": "noodle",
        "desc": "卡点精确到毫秒，任何僵局掏出一桶热泡面都能强行打断施法进入三分钟冷却。",
        "keywords": ["泡面", "面", "吃", "叉子", "热水", "三分钟", "饿", "宵夜", "桶", "等", "暂停", "卡点", "香"],
        "dice_bonus": 3,
        "effect_flavors": [
            "红烧牛肉的霸道热气精准扑向风暴中心，时间仿佛被按下了三分钟浸泡倒计时，所有人不由自主吞了口口水。",
            "在最紧绷的对峙秒针上，叉子卡住杯盖的那一声清脆『咔哒』硬生生打断了对方的全套施法前摇。",
            "你淡定地掀起一角面盖，热浪携带的碳水安抚力场让火药味瞬间降成了夜宵拼桌局。",
        ],
        "suggestion": "凭空掏出一桶热气腾腾的泡面启动「泡面时间领主」，强制全场进入三分钟停火冷却",
    },
    {
        "id": "cat_creditor",
        "name": "橘猫债权人",
        "rarity": "SR",
        "category": "cat",
        "desc": "全市流浪猫都欠你小鱼干，危机时刻必有胖橘从阴影里叼来离谱但好用的道具。",
        "keywords": ["猫", "喵", "小鱼干", "橘", "宠物", "抓", "挠", "摸", "罐头", "喵星", "流浪"],
        "dice_bonus": 3,
        "effect_flavors": [
            "一只体重严重超标的大橘从通风口优雅砸落，嘴里叼着一把谁也没见过的神秘钥匙或备份 U 盘。",
            "远处传来一声浑厚的喵呜号角，附近三条街的流浪猫瞬间在窗台排成一排，用死亡凝视替你撑场。",
            "胖橘慢条斯理地用屁股精准坐住了现场最重要的开关，并回头向你投来『账已两清』的倨傲眼神。",
        ],
        "suggestion": "敲敲口袋轻声唤喵，触发「橘猫债权人」让讨债胖橘空降救场",
    },
    {
        "id": "coincidence_magnet",
        "name": "离谱巧合磁铁",
        "rarity": "SR",
        "category": "magnet",
        "desc": "随手扔个纸团、绊一脚或按错键，都能精准砸中隐藏大佬或触发神秘机关。",
        "keywords": ["扔", "抛", "摔", "绊", "砸", "碰巧", "随便", "盲猜", "按错", "掉", "滑", "撞", "滚"],
        "dice_bonus": 3,
        "effect_flavors": [
            "那个本该落进垃圾桶的随手一抛，在空气里划出违背空气动力学的弧线，精准弹飞了暗处的一个遥控器。",
            "你脚下踩到的那块不起眼地砖竟然发出『咔嚓』一声闷响，连带着旁边的暗格和隐藏菜单一起弹了出来。",
            "物理引擎似乎对你开了绿色通道，连串三次反弹后竟刚好把问题甩进了最意想不到的受益人手里。",
        ],
        "suggestion": "索性闭眼随手一扔，赌一把「离谱巧合磁铁」触发隐藏机关或神仙反弹",
    },
    {
        "id": "wifi_empath",
        "name": "人形路由器共情",
        "rarity": "SR",
        "category": "wifi",
        "desc": "能感知附近电子设备的怨气，轻拍两下电器或念段代码常能引发赛博神迹。",
        "keywords": ["蓝牙", "wifi", "WiFi", "网络", "信号", "手机", "电脑", "投影", "屏幕", "断网", "拍", "重启", "黑客", "系统", "代码", "电器"],
        "dice_bonus": 3,
        "effect_flavors": [
            "你掌心拍上外壳的瞬间，附近三台路由器的指示灯齐刷刷变成虔诚的翠绿色，连蓝牙延迟都归零了。",
            "原本罢工的电子设备仿佛听懂了你的安抚低语，自动把后台积压的羞耻日志切换成了无害的宇宙屏保。",
            "电磁场顺着你的指尖打了个寒颤，全场屏幕同步闪过一行连原厂工程师都看不懂的神秘绿字。",
        ],
        "suggestion": "伸手轻拍附近电子设备并安抚它，发动「人形路由器共情」强行改写信号流向",
    },
    {
        "id": "square_dance_aura",
        "name": "广场舞领舞霸气",
        "rarity": "SR",
        "category": "dance",
        "desc": "只要踩准节拍振臂一挥，方圆五十米大爷大妈与路人都会不自觉跟跳起舞。",
        "keywords": ["跳", "舞", "歌", "音乐", "节拍", "嗨", "外放", "音响", "大妈", "大爷", "广场", "甩手", "唱", "扭"],
        "dice_bonus": 3,
        "effect_flavors": [
            "你刚跨出第一步垫步，空气里仿佛自动响起 128 BPM 的震耳鼓点，路过的大爷大妈肌肉记忆当场激活。",
            "原本气势汹汹的围观人群在莫名律动中整齐划一地向左摆手、向右跺脚，连保安都忍不住跟着卡点。",
            "这股霸道的领舞气场瞬间瓦解了剑拔弩张的气氛，现场硬生生演变成了一场大型全民健身快闪。",
        ],
        "suggestion": "当场外放神曲踩准鼓点，触发「广场舞领舞霸气」带偏全场节奏",
    },
    {
        "id": "static_max",
        "name": "万伏静电体质",
        "rarity": "R",
        "category": "electric",
        "desc": "握手必冒蓝火，触碰金属、麦克风或门禁常意外引发赛博放电奇观。",
        "keywords": ["电", "摸", "握手", "门禁", "按钮", "金属", "静电", "火花", "麻", "碰", "击掌", "麦克风"],
        "dice_bonus": 2,
        "effect_flavors": [
            "指尖刚一靠近金属表面，一道耀眼的蓝紫色小闪电『啪』地炸响，顺带把对方的发型电出了蒲公英特效。",
            "这记精准的万伏静电直接让门禁系统短暂失忆，误以为你是手持最高权限卡的神秘维护员。",
            "蓝色电弧顺着你的袖口劈啪作响，在昏暗光线下活脱脱像一位随时准备降下雷罚的都市术士。",
        ],
        "suggestion": "主动伸手和对方礼貌握手，用「万伏静电体质」给这场对话来点高压火花",
    },
    {
        "id": "bargain_god",
        "name": "菜场砍价宗师",
        "rarity": "R",
        "category": "luck",
        "desc": "任何谈判都能用『抹个零再送根葱』的气势把对手绕晕，顺手再白嫖一点筹码。",
        "keywords": ["砍价", "讲价", "便宜", "抹零", "送", "钱", "卖", "买", "交易", "谈判", "条件", "打折", "葱", "合同", "换"],
        "dice_bonus": 2,
        "effect_flavors": [
            "你熟练地摆出『这价我上隔壁买去』的经典转身动作，对方原本寸步不让的气势当场就矮了半截。",
            "经过一通夹杂着抹零、搭赠和人情世故的高密度话术轰炸，对方晕晕乎乎不仅松了口还倒贴你一份好处。",
            "你伸出两根手指轻描淡写报出一个离谱对折价，现场空气凝固得宛如早市八点半的番茄摊。",
        ],
        "suggestion": "掏出计算器启动「菜场砍价宗师」，要求对方抹零道歉并附赠额外补偿",
    },
    {
        "id": "lucid_sleepwalk",
        "name": "微操梦游症",
        "rarity": "R",
        "category": "dream",
        "desc": "闭眼三秒就能进入自动闪避与神级手速托管状态，醒来自己都不知道咋办到的。",
        "keywords": ["闭眼", "睡", "梦", "打盹", "装睡", "闪避", "手速", "托管", "躺", "困", "昏", "迷糊"],
        "dice_bonus": 2,
        "effect_flavors": [
            "你双目一闭切换成底层潜意识托管，身体竟以毫米级微操优雅躲过了全部飞溅物并反手接住了掉落物。",
            "在旁人看来你仿佛陷入了高深莫测的禅定状态，其实你只是站着睡了三秒顺便完成了全场最优操作。",
            "脑内闹钟响起时你淡定睁眼，发现所有人正用仰望扫地僧的敬畏目光盯着你刚刚完成的极限连招。",
        ],
        "suggestion": "深吸一口气当场闭眼三秒，交给「微操梦游症」进入自动神级托管",
    },
    {
        "id": "plant_gossip",
        "name": "绿植树洞窃听者",
        "rarity": "R",
        "category": "plant",
        "desc": "办公室发财树和路边仙人掌会偷偷向你透露谁在摸鱼、谁藏着私房秘密。",
        "keywords": ["树", "花", "草", "植物", "发财树", "仙人掌", "盆栽", "叶", "绿植", "浇水", "秘密", "八卦"],
        "dice_bonus": 2,
        "effect_flavors": [
            "角落那盆快枯死的发财树突然沙沙颤动，像憋了一整年的吃瓜群众一样把关键内幕抖了个干干净净。",
            "你假装俯身给仙人掌浇水，其实已经听清了半小时前某位大人物站在这儿打的那通秘密电话。",
            "两片绿叶无风自动精准朝某个方向弯了弯腰，为你指出了全场最不为人知的破局死角。",
        ],
        "suggestion": "凑到旁边盆栽前假装赏花，触发「绿植树洞窃听者」套取现场绝密八卦",
    },
    {
        "id": "spicy_engine",
        "name": "特辣核动力胃",
        "rarity": "R",
        "category": "spicy",
        "desc": "吃点辣的瞬间智商与语速翻倍，但打嗝自带一股让人不敢招惹的火药气场。",
        "keywords": ["辣", "辣椒", "火锅", "烧烤", "喷火", "打嗝", "吃辣", "红油", "芥末", "火药", "骂", "嘴炮", "辩论"],
        "dice_bonus": 2,
        "effect_flavors": [
            "辛辣能量顺着脊椎轰然点火，你的语速瞬间突破每分钟四百字，金句与逻辑像连珠炮一样砸蒙全场。",
            "一记带着红油余威的响亮喷嚏兼打嗝扑面而来，气势直接把对面强行逼退了两大步。",
            "辣度激发的肾上腺素让你眼睛亮得吓人，原本理亏的局面硬是被你喷成了一场单方面碾压。",
        ],
        "suggestion": "猛吸一口辣椒油启动「特辣核动力胃」，用超音速连珠炮反客为主",
    },
    {
        "id": "meme_historian",
        "name": "冷门烂梗考古家",
        "rarity": "R",
        "category": "mirror",
        "desc": "总能对上十年前的古早网络暗号，意外在陌生大佬身上认出同道中人。",
        "keywords": ["梗", "暗号", "对暗号", "表情包", "台词", "土味", "经典", "老歌", "贴吧", "非主流", "中二", "回忆", "诗"],
        "dice_bonus": 2,
        "effect_flavors": [
            "那句羞耻度爆表的古早烂梗脱口而出，没想到对面那位高冷精英瞳孔骤然放大，默默接上了下半句！",
            "一段尘封十年的互联网黑历史暗号在空气中完成握手，严酷的对抗当场变成了感天动地的老网友认亲。",
            "围观群众满脸茫然，但掌握话语权的隐藏大佬却突然对你露出了『终于找到组织』的慈祥微笑。",
        ],
        "suggestion": "甩出一句十年前的古早网络暗号，靠「冷门烂梗考古家」试探对方隐藏身份",
    },
    {
        "id": "polite_nemesis",
        "name": "极致礼貌反杀",
        "rarity": "R",
        "category": "grandma",
        "desc": "越彬彬有礼鞠躬微笑道歉，对方就越心虚自我怀疑到彻底崩溃。",
        "keywords": ["礼貌", "鞠躬", "道歉", "谢谢", "对不起", "微笑", "客气", "请", "敬礼", "温和", "冷静", "优雅"],
        "dice_bonus": 2,
        "effect_flavors": [
            "你标准得堪比五星级大堂经理的九十度鞠躬，反倒把原本理直气壮的对方鞠得一阵脊背发凉。",
            "那句温柔诚恳到过分的『实在不好意思给您添麻烦了，都是我的错』，瞬间让围观群众全站到了你这边。",
            "在极致礼貌的道德高地压迫下，对方气得张口结舌，反而当场自己说漏了一个更尴尬的破绽。",
        ],
        "suggestion": "面带最灿烂微笑九十度鞠躬，施展「极致礼貌反杀」让对方陷入道德自我怀疑",
    },
    {
        "id": "lost_and_found",
        "name": "失物招领体质",
        "rarity": "R",
        "category": "magnet",
        "desc": "兜里总能摸出刚好派上用场的奇怪零碎物件，比如半截蜡笔或备用螺母。",
        "keywords": ["兜", "口袋", "摸", "掏", "翻", "道具", "东西", "小物件", "胶带", "硬币", "纸条", "工具", "包里"],
        "dice_bonus": 2,
        "effect_flavors": [
            "你在裤兜最深处随手一摸，竟然摸出一卷绝缘胶带、半张游乐园旧票和一枚严丝合缝的黄铜垫圈。",
            "这些谁也不知道什么时候塞进来的奇葩杂物，此刻竟拼凑出了一套堪称军工级的临时补救工具。",
            "旁边目睹全过程的人已经开始怀疑你的外套内衬是不是偷偷缝了一个异次元百宝袋。",
        ],
        "suggestion": "淡定伸手进裤兜里一阵猛翻，借「失物招领体质」掏出意想不到的破局小道具",
    },
    {
        "id": "quantum_wallet",
        "name": "薛定谔的零钱袋",
        "rarity": "SR",
        "category": "luck",
        "desc": "越穷的时候越能摸出一枚决定历史走向的古怪硬币或旧收据。",
        "keywords": ["硬币", "钱包", "穷", "没钱", "付", "抛硬币", "赌", "投币", "小票", "收据", "券", "票"],
        "dice_bonus": 3,
        "effect_flavors": [
            "原本空空如也的钱包夹层突然滑出一枚微微发烫的神秘纪念币，背面竟然印着今天的精准日期。",
            "你弹起硬币的那一刻，空气仿佛被切成了正反两个叠加态，直到它叮当落定才强行坍缩出一条活路。",
            "一张早已褪色的旧超市优惠券不知为何成了此刻最有力的时间线不在场证明。",
        ],
        "suggestion": "翻开干瘪钱包启动「薛定谔的零钱袋」，抛一枚命运硬币决定接下来的荒诞走向",
    },
    {
        "id": "butterfly_sneeze",
        "name": "混沌喷嚏风暴",
        "rarity": "SSR",
        "category": "rain",
        "desc": "一个响亮喷嚏能物理意义上吹跑关键纸条、改写风向，堪称人体台风眼。",
        "keywords": ["喷嚏", "阿嚏", "吹", "风", "纸", "飘", "鼻子", "灰", "气流", "扇", "喘", "吸气"],
        "dice_bonus": 4,
        "effect_flavors": [
            "一声震耳欲聋的『阿——嚏！』卷起局部微气候气旋，把桌上那张决定命运的文件精准掀翻到了最有利那一面。",
            "空气动力学在此刻展现了它最调皮的一面，一缕微小喷嚏气流竟意外触发了天花板上的感应报警风幕。",
            "飘飞的纸片在空中划出慢动作诗意轨迹，其中一张不偏不倚糊在了全场最爱找茬的人脸上。",
        ],
        "suggestion": "仰头狠狠憋出一个响亮喷嚏，触发「混沌喷嚏风暴」直接用微气候吹改局面",
    },
    {
        "id": "grandma_favorite",
        "name": "长辈缘满级光环",
        "rarity": "SR",
        "category": "grandma",
        "desc": "任何严肃长辈、阿姨或宿管看到你都忍不住想塞水果并无条件帮你撑腰。",
        "keywords": ["阿姨", "大爷", "奶奶", "爷爷", "妈", "爸", "长辈", "宿管", "阿姨", "老师", "教授", "水果", "橘子", "撑腰", "乖"],
        "dice_bonus": 3,
        "effect_flavors": [
            "旁边的热心长辈一眼就觉得你眉清目秀像自家外甥，二话不说提着菜篮子站出来替你把对方训了一顿。",
            "一颗刚剥好皮的砂糖橘被热情地塞进你手心，整个现场的气氛瞬间从剑拔弩张切成了暖心家庭伦理剧。",
            "原本板着脸的权威人士竟然莫名慈祥地拍拍你肩膀：『这孩子看着就老实，我看这事儿不能全怪他！』",
        ],
        "suggestion": "乖巧露出一排小白牙，激活「长辈缘满级光环」召唤现场长辈阿姨为你强势撑腰",
    },
    {
        "id": "deja_vu_spoiler",
        "name": "既视感剧透眼",
        "rarity": "SSR",
        "category": "time",
        "desc": "偶尔能提前看到未来 10 秒的荒诞头条标题，抢占离谱先机。",
        "keywords": ["预言", "未来", "提前", "既视感", "头条", "剧透", "看穿", "直觉", "占卜", "预测", "先"],
        "dice_bonus": 4,
        "effect_flavors": [
            "你视网膜边缘突然闪过一行滚动的弹幕剧透，精准预告了三秒后即将发生的离谱社死事故！",
            "趁着未来还没来得及落地，你提前半步优雅侧身，完美让原本冲着你来的灾难滑进了反派怀里。",
            "『等一下，十秒后左边那个人会说一句极其离谱的话』——你脱口而出的精准预告直接把全场看傻了。",
        ],
        "suggestion": "眯眼凝视空气发动「既视感剧透眼」，提前剧透三秒后的荒诞反转抢占先机",
    },
    {
        "id": "local_rain",
        "name": "局部阵雨召唤师",
        "rarity": "CURSE",
        "category": "rain",
        "desc": "孽缘双刃剑！情绪一激动头顶 2 米必下暴雨，自带悲情 BGM，容易滑倒但也常浇灭意外。",
        "keywords": ["雨", "哭", "悲伤", "激动", "湿", "水", "滑", "淋", "雷", "云", "崩溃", "抬头", "伞"],
        "dice_bonus": 3,
        "effect_flavors": [
            "一朵巴掌大的乌云瞬间在你头顶两米处极速凝结，哗啦啦泼下只淋湿你和方圆一米的绝版局部暴雨！",
            "雨水顺着地面漫成一条反光小河，不仅自带韩剧分手滤镜，还极其凑巧地浇短路了旁边某台可疑设备。",
            "湿漉漉的悲情特效让在场众人瞬间忘了追究责任，反而开始手忙脚乱地到处找干毛巾和热姜汤。",
        ],
        "suggestion": "强行挤出悲伤情绪召唤「局部阵雨召唤师」，用头顶精准暴雨浇熄现场火药味",
    },
    {
        "id": "mic_magnet",
        "name": "聚光灯社死磁铁",
        "rarity": "CURSE",
        "category": "wifi",
        "desc": "孽缘双刃剑！越想低调溜走，越会被全场摄像头和话筒怼脸直播，但人气爆棚。",
        "keywords": ["低调", "溜", "躲", "藏", "直播", "话筒", "镜头", "拍", "视频", "社死", "红", "热搜", "曝光"],
        "dice_bonus": 3,
        "effect_flavors": [
            "你明明只是想悄悄挪到角落，头顶的追光灯却像装了人脸追踪一样『啪』地死死钉在了你的脑门上！",
            "旁边不知谁开着的手机直播镜头顺手一转，二十万在线网友正津津有味地实时围观你此刻的灵魂微表情。",
            "社死能量越积越厚竟物极必反，弹幕区瞬间被『这哥们太真实了』『快给他开个专栏』刷成了一片海洋。",
        ],
        "suggestion": "索性反向操作主动抢镜，利用「聚光灯社死磁铁」把私下尴尬直接炒成全网直播秀",
    },
    {
        "id": "truth_hiccup",
        "name": "大实话打嗝症",
        "rarity": "CURSE",
        "category": "bluff",
        "desc": "孽缘双刃剑！一紧张就打嗝并脱口而出一句扎心真相，往往瞬间引发全场地震。",
        "keywords": ["真话", "实话", "打嗝", "憋", "秘密", "揭穿", "吐槽", "坦白", "说漏", "紧张", "直言"],
        "dice_bonus": 3,
        "effect_flavors": [
            "你刚想客套一句，膈肌却不受控制地『嗝！』了一声，一句最直白锋利的扎心真相瞬间响彻全场！",
            "空气骤然降至冰点——偏偏你那句脱口而出的大实话戳破了在场每个人心照不宣却无人敢提的皇帝新衣。",
            "原本虚伪的寒暄被一声清脆的打嗝震得粉碎，局面虽然惊险刺激，但意外逼出了真正的幕后底牌。",
        ],
        "suggestion": "深吸一口气故意引发「大实话打嗝症」，当众用一句扎心真话炸穿僵局",
    },
    {
        "id": "gps_dimension",
        "name": "第四维路痴",
        "rarity": "CURSE",
        "category": "time",
        "desc": "孽缘双刃剑！抄近道必走错门，但总能阴差阳错闯进不该进的神秘后台核心区。",
        "keywords": ["逃", "跑", "走", "门", "近道", "电梯", "楼梯", "躲", "撤", "迷路", "转角", "出口", "溜"],
        "dice_bonus": 3,
        "effect_flavors": [
            "你本想按直觉抄近道溜走，结果推开那扇写着『保洁室』的门，迎面竟是整栋楼谁也没见过的神秘中控台！",
            "空间拓扑学在你脚下打了个优雅的蝴蝶结，绕了三个右转后你居然从对方背后的演讲台门帘里钻了出来。",
            "虽说完全没走到目的地，但你在迷路途中意外拾获了一块连导航地图都拒绝显示的隐藏区域通行权。",
        ],
        "suggestion": "凭直觉随便挑一扇不起眼的门冲进去，靠「第四维路痴」误打误撞闯入隐藏后台",
    },
]
TALENTS_BY_ID = {t["id"]: t for t in TALENTS}


SCENARIOS = [
    {
        "id": "elevator_boss",
        "title": "早八电梯卡在 13.5 层",
        "tag": "职场惊魂",
        "difficulty": "★★☆",
        "opening_scene": (
            "周一早八点五十九分，写字楼电梯发出诡异咯吱声后精准悬停在 13.5 层。"
            "更窒息的是，轿厢里只有你和死对头老板——他正死死盯着你手里那杯没盖紧的超大杯冰美式，"
            "嗓子一清准备追问你昨晚忘发的周报。"
        ),
        "initial_stats": {"absurdity": 16, "legend": 12, "sanity": 76, "luck": 54},
        "domain_nouns": ["死对头老板", "冰美式", "周报", "电梯紧急按钮", "保洁阿姨", "整栋写字楼"],
        "starter_suggestions": [
            "假装淡定喝一口冰美式，一本正经汇报『我其实在测试电梯应急逃生流程』",
            "把冰美式往老板手边一递，声称这是提神用特调咖啡并顺势吹起公司战略彩虹屁",
            "对着电梯顶部通风口拍两下，大喊一声『楼上的朋友别急，我这就叫外援』",
        ],
    },
    {
        "id": "pigeon_key",
        "title": "公园长椅被墨镜肥鸽碰瓷",
        "tag": "都市奇遇",
        "difficulty": "★★☆",
        "opening_scene": (
            "午休时你在公园长椅吃煎饼果子，一只戴着微型黑墨镜的圆滚滚白鸽突然精准空降到你膝盖上。"
            "它威严地盯了你三秒，随后张嘴吐出一把温热的黄铜钥匙，以及半张印着今日日期的泛黄藏宝图。"
        ),
        "initial_stats": {"absurdity": 22, "legend": 14, "sanity": 80, "luck": 58},
        "domain_nouns": ["墨镜肥鸽", "黄铜钥匙", "煎饼果子", "公园大爷", "长椅地下石砖", "市民热线"],
        "starter_suggestions": [
            "掰下半块脆皮煎饼递给肥鸽，严肃询问『这单地下委托报酬怎么结』",
            "举起黄铜钥匙对准阳光喊出『暗号已确认』，看看公园里谁会突然回头",
            "掏出手机给墨镜肥鸽拍张证件照，发朋友圈配文『谁家间谍落单了』",
        ],
    },
    {
        "id": "defense_bluetooth",
        "title": "毕业答辩投影仪连错蓝牙",
        "tag": "校园社死",
        "difficulty": "★★★",
        "opening_scene": (
            "答辩大厅座无虚席，五位板着脸的评审教授正端起保温杯准备发难。"
            "你刚按下翻页笔，身后十米巨幕却突然被某人的蓝牙劫持——先是炸响一段震耳土味战歌，"
            "紧接着大屏跳出一张标注着神秘红色坐标的诡异 PPT！"
        ),
        "initial_stats": {"absurdity": 24, "legend": 10, "sanity": 70, "luck": 50},
        "domain_nouns": ["五位评审教授", "巨幕投影", "土味战歌", "保温杯", "红色坐标", "全院师生"],
        "starter_suggestions": [
            "面不改色拿激光笔指向红色坐标：『感谢各位老师配合我演示第一章的震撼引入！』",
            "顺着土味战歌的鼓点在讲台上帅气一抖肩，把尴尬事故硬演成跨学科行为艺术",
            "假装掏出翻页笔连拍三下讲台，宣布实验室刚捕获到一条不明来源的蓝牙暗号",
        ],
    },
    {
        "id": "blind_date_nemesis",
        "title": "相亲对象竟是昨晚游戏宿敌",
        "tag": "恋爱修罗",
        "difficulty": "★★☆",
        "opening_scene": (
            "烛光摇曳的高档西餐厅里，介绍人夸上天的温文尔雅精英正优雅地切着牛排。"
            "偏偏他桌上的手机突然响起熟悉的绝版音效——昨晚在峡谷草丛蹲了你整整十次、"
            "还发语音疯狂嘲讽你菜的顶级刺客，就是眼前这位！"
        ),
        "initial_stats": {"absurdity": 18, "legend": 15, "sanity": 74, "luck": 56},
        "domain_nouns": ["精英宿敌", "西餐厅牛排", "绝版音效", "侍应生小哥", "隔壁桌媒人", "游戏战绩"],
        "starter_suggestions": [
            "端起柠檬水淡淡一笑：『先生，你切牛排的走位很像昨晚在草丛蹲我的老六』",
            "立刻当着他的面掏手机开一局单挑，宣称谁先输谁买单并负责以后洗碗",
            "故意把红酒杯轻轻往前一推，用最礼貌的腔调询问『需要我给你放个闪现吗』",
        ],
    },
    {
        "id": "vending_diary",
        "title": "凌晨便利店的时空贩卖机",
        "tag": "深夜怪谈",
        "difficulty": "★★★",
        "opening_scene": (
            "凌晨两点十四分，街角无人便利店的旧贩卖机发出嗡嗡低鸣。"
            "你投下兜里最后一枚硬币想买罐热可可，取物口却『哐当』滚出一只结着白霜的神秘铁盒——"
            "标签上用烫金字体赫然印着：《你明日中午塌房实录》！"
        ),
        "initial_stats": {"absurdity": 26, "legend": 16, "sanity": 68, "luck": 52},
        "domain_nouns": ["时空贩卖机", "神秘铁盒", "打瞌睡店员", "热可可", "街角监控", "明日头条"],
        "starter_suggestions": [
            "当场拧开铁盒大声宣读里面的离谱标题，看便利店里会不会跳出时间管理局",
            "对着贩卖机投币口鞠个躬并塞进一张超市小票，试试能不能退货换个好未来",
            "用铁盒拍一拍贩卖机侧面，压低声音问『能不能把塌房改成一夜暴富』",
        ],
    },
    {
        "id": "group_chat_voice",
        "title": "五百人业主群误发中二语音",
        "tag": "赛博社死",
        "difficulty": "★★★",
        "opening_scene": (
            "你刚把一段 59 秒、包含学猫叫、中二吟唱和吐槽物业大爷假发的羞耻语音，手滑发进了 500 人小区业主总群！"
            "更绝望的是，屏幕弹出『已超过撤回时间』，顶部赫然闪烁着——【群主兼物业经理 正在输入中……】"
        ),
        "initial_stats": {"absurdity": 25, "legend": 12, "sanity": 66, "luck": 50},
        "domain_nouns": ["五百人业主群", "59秒语音", "物业经理", "小区大妈", "楼道音响", "撤回灰键"],
        "starter_suggestions": [
            "火速补发一条：『各位邻居抱歉，刚才是在排练小区春晚防诈骗小品，请帮我打分！』",
            "一不做二不休再发一条 60 秒更燃的中二配音，彻底把社死改造成『匿名声优福利』",
            "艾特群主并私聊甩出红包，诚恳提议明天免费替物业录一段霸气门禁提示音将功折罪",
        ],
    },
]
SCENARIOS_BY_ID = {s["id"]: s for s in SCENARIOS}


ENDINGS_POOL = [
    {
        "id": "butterfly_god",
        "title": "🦋 混沌创世神·蝴蝶之主",
        "crest_type": "cosmic",
        "min_absurd": 82,
        "min_legend": 72,
        "headline": "《世界线重塑报告：一切奇迹，竟起源于那一次离谱的抖机灵》",
        "epilogue": (
            "从微不足道的一声扇动开始，你的每一步操作都精准踩中了概率学的盲区。"
            "科研机构至今无法复现那条疯狂的因果链，只能在教科书首页贴上你的照片并标注："
            "『当现实过于乏味时，请允许这位当事人再试一次。』"
        ),
    },
    {
        "id": "pigeon_godfather",
        "title": "🕊️ 跨物种地下教父",
        "crest_type": "crown",
        "keyword_hint": ["鸽", "猫", "鸟", "鱼干", "动物", "汪"],
        "headline": "《独家专访：全市流浪猫与鸽群为何同时宣布效忠同一位市民？》",
        "epilogue": (
            "人类社交圈还在为你刚刚掀起的荒诞风暴吵得不可开交，而屋檐与公园的生灵早已默默为你加冕。"
            "从此以后，你走到哪条街都有胖橘开路、肥鸽传书——这大概就是宇宙发给好心怪人的最高勋章。"
        ),
    },
    {
        "id": "headline_king",
        "title": "📰 头条焊死·荒诞顶流",
        "crest_type": "fame",
        "min_legend": 78,
        "headline": "《年度热搜霸主诞生！当事人回应：我真的只是想正常过完这一天》",
        "epilogue": (
            "你的名场面被剪成 37 个鬼畜版本在全网疯传，连原本严肃的大人物都忍不住在发布会偷偷引用你的台词。"
            "你明明什么正经事都没干，却莫名其妙成了全城最具松弛感与传奇色彩的活体梗百科。"
        ),
    },
    {
        "id": "physics_breaker",
        "title": "🛸 物理法则破坏者",
        "crest_type": "cosmic",
        "min_absurd": 85,
        "headline": "《紧急公告：由于昨日局地因果律过载，物理教材下周起增订特别附录》",
        "epilogue": (
            "牛顿和拉普拉斯在时空另一端反复核对了三遍草稿纸，最终默默把笔扔进了茶杯。"
            "你用最朴素、最不要命的日常脑洞证明了：只要运气和胆量同时飙车，世界线是会主动拐弯让路的。"
        ),
    },
    {
        "id": "cringe_ascended",
        "title": "🎭 社死尽头即是封神",
        "crest_type": "crown",
        "max_sanity": 28,
        "headline": "《医学奇迹！只要自己彻底放弃尴尬，全世界就都开始认真鼓掌》",
        "epilogue": (
            "你的理智槽几乎见底，但灵魂却在那一刻迎来了前所未有的绝对自由。"
            "从今往后没有任何尴尬能击倒你——因为你已经亲自把『体面』改写成了极具辨识度的个人品牌！"
        ),
    },
    {
        "id": "lucky_escape",
        "title": "🍀 锦鲤护体·全身而退",
        "crest_type": "crown",
        "min_luck": 75,
        "headline": "《离奇收尾！整条街都在议论大事件，真正主角却已端着奶茶微笑退场》",
        "epilogue": (
            "所有潜在的大锅都在最后一秒以惊险却滑稽的弧度擦肩而过。"
            "你不仅毫发无损，还顺手收获了一份莫名其妙的荣誉和一笔意外小幸运——这就是命运偏爱派的优雅。"
        ),
    },
    {
        "id": "quantum_worker",
        "title": "🌀 薛定谔的体面人",
        "crest_type": "paradox",
        "min_absurd": 60,
        "headline": "《都市谜案：他究竟是拯救了今天，还是把昨天也一起搞乱了？》",
        "epilogue": (
            "没人能说清这场闹剧究竟算大成功还是史诗乌龙——但在每一个平行世界里，"
            "见过你表演的人都发誓自己这辈子再也没见过如此生动、如此无法预测的日常一天。"
        ),
    },
    {
        "id": "chaos_tourist",
        "title": "🎢 荒诞风暴观光客",
        "crest_type": "chaos",
        "headline": "《快讯：一起原本普通的日常小事故，因当事人奇妙选择被永久写入社区传说》",
        "epilogue": (
            "虽然过程跌宕起伏得像坐了一趟没有安全带的过山车，但好在世界线稳稳落在了令人捧腹的结局站台。"
            "记住，你随时可以点开右侧因果树，从任意一幕分叉重来，看看另一条平行宇宙又会疯成什么样！"
        ),
    },
    {
        "id": "time_weaver",
        "title": "⏳ 因果织网大师",
        "crest_type": "paradox",
        "headline": "《档案解密：一场跨越五幕的连锁奇迹，藏着令人拍案叫绝的草蛇灰线》",
        "epilogue": (
            "当你回头凝视那棵亲手种下的蝴蝶因果树，每一枚微小选择都像星辰一样串联成不可思议的星座。"
            "或许生活的意义并不在于每一步都正确，而在于敢在无聊脚本里突然扇动一下翅膀。"
        ),
    },
    {
        "id": "zen_survivor",
        "title": "🧘 暴风眼里的淡定僧",
        "crest_type": "paradox",
        "min_sanity": 60,
        "headline": "《奇观！四周闹翻天之际，核心当事人依然保持情绪稳定并顺手喝完了水》",
        "epilogue": (
            "整个世界都在围着你的操作原地旋转，只有你的心率稳定得像一块在空调房里晒太阳的鹅卵石。"
            "这份在荒诞海啸中泰山崩于前而色不变的绝技，足以让你在任何未来副本里横着走。"
        ),
    },
    {
        "id": "midnight_legend",
        "title": "🌙 城市怪谈新编作者",
        "crest_type": "fame",
        "headline": "《都市新传说诞生：今后每次遇到离谱巧合，大家都会先念出你的名字》",
        "epilogue": (
            "你留下的不是麻烦，而是一整套可供整座城市津津乐道十年的饭后谈资。"
            "多年以后仍有人在咖啡馆压低声音讲起你的故事，并感叹：『那天我要是在现场就好了！』"
        ),
    },
    {
        "id": "meme_saint",
        "title": "👑 人类迷惑行为圣徒",
        "crest_type": "chaos",
        "headline": "《年度金奖揭晓：这位选手用纯天然脑洞重新定义了『峰回路转』》",
        "epilogue": (
            "在所有平平无奇的选项里，你偏偏挑出了连 AI 都要愣半秒的那一条。"
            "结果证明，荒诞并非失控，而是一种极度稀缺的浪漫超能力！"
        ),
    },
]


# ============================================================
# 2. Utilities & Bridge / HTTP Helpers
# ============================================================

def clamp(value: int, low: int, high: int) -> int:
    return max(low, min(high, value))


def http_json(
    method: str,
    url: str,
    payload: dict | None = None,
    headers: dict | None = None,
    timeout: float = 10.0,
) -> tuple[int, dict | str]:
    req_headers = {"Accept": "application/json"}
    if headers:
        req_headers.update(headers)
    data = None
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        req_headers["Content-Type"] = "application/json; charset=utf-8"

    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            try:
                return resp.status, json.loads(raw)
            except Exception:
                return resp.status, raw
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        try:
            return err.code, json.loads(raw)
        except Exception:
            return err.code, raw


def check_bridge_status() -> dict:
    try:
        code, data = http_json("GET", f"{BRIDGE_HUB_URL}/health", timeout=1.5)
        if code == 200 and isinstance(data, dict) and data.get("ok"):
            connected = bool(data.get("connected"))
            paused = bool(data.get("paused"))
            if connected and not paused:
                msg = "Edge Gemini 桥接在线，可免 Key 真 AI 推演蝴蝶效应"
            elif connected and paused:
                msg = "Edge 桥接扩展当前已暂停，请在 Edge 扩展图标中恢复"
            else:
                msg = "本地桥接已启动，但未检测到已登录的 Edge Gemini 标签页（请手动打开 gemini.google.com）"
            return {
                "hub_running": True,
                "connected": connected and not paused,
                "paused": paused,
                "message": msg,
            }
    except Exception:
        pass
    return {
        "hub_running": False,
        "connected": False,
        "paused": False,
        "message": "未检测到本地 Edge 桥接服务（切到 Edge 模式推演时会静默拉起本地桥接，绝不自动启动 Edge）",
    }


def ensure_bridge_hub_silent() -> bool:
    """Start ONLY local bridge_hub.py silently without launching Edge."""
    status = check_bridge_status()
    if status["hub_running"]:
        return True
    if not BRIDGE_HUB_SCRIPT.exists():
        return False

    creation_flags = 0
    if sys.platform == "win32":
        creation_flags = subprocess.CREATE_NO_WINDOW | subprocess.DETACHED_PROCESS
    try:
        subprocess.Popen(
            [sys.executable, str(BRIDGE_HUB_SCRIPT)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
            creationflags=creation_flags,
            close_fds=True,
        )
    except Exception:
        return False

    for _ in range(6):
        time.sleep(0.25)
        if check_bridge_status()["hub_running"]:
            return True
    return False


def extract_json_payload(text: str) -> dict:
    cleaned = (text or "").strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, re.DOTALL | re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    else:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end != -1 and end > start:
            cleaned = cleaned[start : end + 1]
    cleaned = re.sub(r",\s*([}\]])", r"\1", cleaned)
    obj = json.loads(cleaned)
    if not isinstance(obj, dict):
        raise ValueError("AI 返回内容不是 JSON 对象")
    return obj


# ============================================================
# 3. Authoritative D20 Dice & Talent Resonance Engine
# ============================================================

def detect_talent_resonance(action_text: str, talents: list[dict], scenario_text: str = "") -> dict | None:
    text = (action_text or "").strip()
    low_text = text.lower()
    best_match = None
    best_score = 0

    for raw_t in talents[:3]:
        if not isinstance(raw_t, dict):
            continue
        tid = str(raw_t.get("id", ""))
        canonical = TALENTS_BY_ID.get(tid)
        t_name = str(raw_t.get("name") or (canonical["name"] if canonical else "")).strip()
        if not t_name:
            continue
        t_keywords = list(canonical["keywords"]) if canonical else [k.strip() for k in re.split(r"[\s,，、/]+", t_name) if len(k.strip()) >= 1]
        if raw_t.get("keywords") and isinstance(raw_t.get("keywords"), list):
            t_keywords.extend([str(k) for k in raw_t["keywords"] if str(k).strip()])
        # For custom talents, extract meaningful bigrams from name & desc
        if not canonical:
            desc = str(raw_t.get("desc", ""))
            for token in re.findall(r"[\u4e00-\u9fff]{2,3}|[a-zA-Z0-9]{2,}", f"{t_name} {desc}"):
                if token not in t_keywords:
                    t_keywords.append(token)

        score = 0
        matched_word = ""
        if t_name.lower() in low_text:
            score += 10
            matched_word = t_name
        for kw in t_keywords:
            kw_clean = kw.strip().lower()
            if kw_clean and kw_clean in low_text:
                score += 4 if len(kw_clean) >= 2 else 2
                if not matched_word:
                    matched_word = kw.strip()
        # Subtle passive resonance with scenario keywords
        if score == 0 and scenario_text:
            for kw in t_keywords[:4]:
                if len(kw) >= 2 and kw.lower() in scenario_text.lower() and random.random() < 0.25:
                    score = 1
                    matched_word = kw
                    break

        if score > best_score:
            best_score = score
            bonus = int(canonical["dice_bonus"]) if canonical else clamp(int(raw_t.get("dice_bonus", 3)), 2, 4)
            best_match = {
                "id": tid or "custom",
                "name": t_name,
                "rarity": str(raw_t.get("rarity") or (canonical["rarity"] if canonical else "SR")),
                "category": str(raw_t.get("category") or (canonical["category"] if canonical else "magnet")),
                "desc": str(raw_t.get("desc") or (canonical["desc"] if canonical else "")),
                "bonus": bonus,
                "matched_word": matched_word or t_name[:4],
                "is_curse": str(raw_t.get("rarity") or (canonical["rarity"] if canonical else "")).upper() == "CURSE",
                "effect_flavors": canonical["effect_flavors"] if canonical else [
                    f"你的专属怪诞天赋【{t_name}】骤然共鸣，现实规则发出一声不堪重负的脆响！",
                    f"关键一秒【{t_name}】意外激活，原本正常的因果链瞬间拐进了无人预测的奇幻支线！",
                ],
            }

    # Passive miracle chance if player wrote a vivid long creative move
    if best_match is None and talents and len(text) >= 14 and random.random() < 0.28:
        pick = random.choice([t for t in talents[:3] if isinstance(t, dict)] or talents[:1])
        tid = str(pick.get("id", ""))
        canonical = TALENTS_BY_ID.get(tid)
        t_name = str(pick.get("name") or (canonical["name"] if canonical else "奇异直觉"))
        bonus = int(canonical["dice_bonus"]) if canonical else 2
        best_match = {
            "id": tid or "custom",
            "name": t_name,
            "rarity": str(pick.get("rarity") or (canonical["rarity"] if canonical else "SR")),
            "category": str(pick.get("category") or (canonical["category"] if canonical else "magnet")),
            "desc": str(pick.get("desc") or (canonical["desc"] if canonical else "")),
            "bonus": max(2, bonus - 1),
            "matched_word": "被动共鸣",
            "is_curse": str(pick.get("rarity") or "").upper() == "CURSE",
            "effect_flavors": canonical["effect_flavors"] if canonical else [
                f"冥冥之中【{t_name}】在毫无防备时被动触发，悄悄替你的脑洞加了一把混沌燃料！",
            ],
        }
    return best_match


def roll_d20(talent_match: dict | None, current_stats: dict, intervention: str = "none") -> dict:
    if intervention == "reroll":
        base_roll = max(random.randint(1, 20), random.randint(12, 20))
    else:
        base_roll = random.randint(1, 20)
    talent_bonus = talent_match["bonus"] if talent_match else 0
    if intervention == "force_talent" and talent_match:
        talent_bonus += 2
    luck_val = clamp(int(current_stats.get("luck", 55)), 0, 100)
    luck_bonus = 1 if luck_val >= 75 else (-1 if luck_val <= 22 else 0)
    total_roll = base_roll + talent_bonus + luck_bonus

    if base_roll == 20 or total_roll >= 20:
        tier = "crit_success"
        label = "🌟 奇迹大成功"
    elif total_roll >= 13:
        tier = "success"
        label = "✨ 离谱奏效"
    elif total_roll >= 7:
        tier = "twist"
        label = "🌀 荒诞偏移"
    else:
        tier = "backfire"
        label = "💥 史诗大翻车"

    parts = [f"D20({base_roll})"]
    if intervention == "reroll":
        parts[0] += "[改命]"
    if talent_bonus:
        tag = "[觉醒]" if intervention == "force_talent" else ""
        parts.append(f"天赋(+{talent_bonus}){tag}")
    if luck_bonus > 0:
        parts.append(f"气运(+{luck_bonus})")
    elif luck_bonus < 0:
        parts.append(f"霉运({luck_bonus})")
    if intervention == "chaos_boost":
        parts.append("风暴×1.6")
    formula = " + ".join(parts) + f" = {total_roll}"

    return {
        "base_roll": base_roll,
        "talent_bonus": talent_bonus,
        "luck_bonus": luck_bonus,
        "total_roll": total_roll,
        "tier": tier,
        "label": label,
        "formula": formula,
        "intervention": intervention,
    }


def compute_amplification(stats: dict, turn_index: int, chaos_boost: bool = False) -> str:
    absurd = clamp(int(stats.get("absurdity", 20)), 0, 100)
    legend = clamp(int(stats.get("legend", 15)), 0, 100)
    raw = int((12 ** max(1, turn_index)) * (0.4 + (absurd + legend) / 140.0))
    if chaos_boost:
        raw *= 25
    raw = min(raw, 999_800_000)
    return f"1 : {raw:,}"


def force_select_talent(talents: list[dict], forced_talent_id: str = "") -> dict | None:
    if not talents:
        return None
    pick = None
    if forced_talent_id:
        for t in talents:
            if isinstance(t, dict) and str(t.get("id", "")) == forced_talent_id:
                pick = t
                break
    if pick is None:
        pick = next((t for t in talents if isinstance(t, dict)), None)
    if not pick:
        return None
    tid = str(pick.get("id", ""))
    canonical = TALENTS_BY_ID.get(tid)
    t_name = str(pick.get("name") or (canonical["name"] if canonical else "神秘天赋"))
    bonus = int(canonical["dice_bonus"]) if canonical else clamp(int(pick.get("dice_bonus", 3)), 2, 4)
    return {
        "id": tid or "custom",
        "name": t_name,
        "rarity": str(pick.get("rarity") or (canonical["rarity"] if canonical else "SR")),
        "category": str(pick.get("category") or (canonical["category"] if canonical else "magnet")),
        "desc": str(pick.get("desc") or (canonical["desc"] if canonical else "")),
        "bonus": bonus,
        "matched_word": "命运强制觉醒",
        "is_curse": str(pick.get("rarity") or (canonical["rarity"] if canonical else "")).upper() == "CURSE",
        "effect_flavors": canonical["effect_flavors"] if canonical else [
            f"命运之手强行拉满【{t_name}】的共鸣频率，现实法则在这一秒主动让出了一条VIP通道！",
        ],
    }


ENDINGS_UNLOCK_HINTS = {
    "butterfly_god": "荒诞度 ≥ 82 且 传奇度 ≥ 72",
    "pigeon_godfather": "经历含鸽/猫/鸟等生灵元素且荒诞度 ≥ 50",
    "headline_king": "传奇度 ≥ 78 霸榜热搜",
    "physics_breaker": "荒诞度 ≥ 85 突破物理阈值",
    "cringe_ascended": "理智值 SAN ≤ 28 社死封神",
    "lucky_escape": "气运值 ≥ 75 锦鲤护体退场",
    "quantum_worker": "荒诞度 ≥ 60 且理智/传奇均衡",
    "chaos_tourist": "经历跌宕起伏的自然收束",
    "time_weaver": "多幕因果巧妙串联收束",
    "zen_survivor": "理智值 SAN ≥ 62 稳如磐石",
    "midnight_legend": "在都市怪谈边缘完成传说收束",
    "meme_saint": "走出连 AI 都意想不到的离谱路线",
}


def reroll_dm_comment(
    narrator_id: str,
    tier: str,
    formula: str,
    label: str,
    node_title: str,
    talent_name: str = "",
    prev_comment: str = "",
) -> dict:
    narrator = NARRATORS_BY_ID.get(narrator_id, NARRATORS[0])
    t_part = f"【{talent_name}】这一手简直神来之笔，" if talent_name else ""
    pools = {
        "laplace": {
            "crit_success": [
                f"样本「{node_title}」在 99.7% 的常规世界线里都会失败，但你硬是用 {formula} 撕开了奇迹切面。{t_part}物理学会默默为你起立。",
                f"罕见的正向奇点！{t_part}在场所有人的认知偏差被精准导流，建议立刻把这一幕写进混沌学导论。",
            ],
            "success": [
                f"实验结果令人欣慰：「{node_title}」以最小能耗撬动了最大社交熵增。{t_part}数据曲线相当优雅。",
                f"检定 {formula}（{label}）。微小扰动已顺利越过临界点，接下来的连锁反应无需人工干预。",
            ],
            "twist": [
                f"有趣，轨迹出现了 42° 的非预期偏折。「{node_title}」虽然没按计划落地，却意外孵化出更高价值的混乱变量。",
                f"系统记录：当事人以 {formula} 触发了罕见侧支效应，旁观者均已陷入集体困惑。",
            ],
            "backfire": [
                f"非常经典的反相共振案例：「{node_title}」在 {formula} 下精准命中了最尴尬的局部极小值。科研上这叫宝贵负样本。",
                f"请勿慌张，虽然体面值出现显著滑坡，但你为社会学研究贡献了一段无价的社死录像。",
            ],
        },
        "old_k": {
            "crit_success": [
                f"我宣布本桌全场最佳诞生！「{node_title}」打出 {formula}，{t_part}我现在就想给你加鸡腿！",
                f"哇靠，骰神今天是住在你手机里了吗？{label}！台下 NPC 都要给你写表扬信了！",
            ],
            "success": [
                f"漂亮！「{node_title}」居然真让你给蒙过去了，{t_part}这波操作我给 9.5 分，扣 0.5 分怕你骄傲。",
                f"{formula}，稳稳过检！我原本写的翻车剧本只能含泪撕掉重写了。",
            ],
            "twist": [
                f"哎哟喂，{formula}——没全崩但彻底拐进喜剧片场了！{t_part}行吧，我就喜欢这种失控感。",
                f"「{node_title}」勉强过关，不过你刚顺手把下一幕的锅越滚越大啦，哈哈哈！",
            ],
            "backfire": [
                f"噗哈哈哈哈！{formula}，{label}！兄弟，我刚提醒过你别立 flag 吧？「{node_title}」直接炸穿地心！",
                f"团灭预警拉响！你这一手要是不剪成鬼畜视频，简直对不起骰子刚才那一声惨叫。",
            ],
        },
        "moira": {
            "crit_success": [
                f"赞美星穹！「{node_title}」在 {formula} 的金辉中绽放，{t_part}连沉睡的命运女神都为你轻轻击节。",
                f"奇迹之弧划破夜幕！此刻起，这条世界线将铭刻下你的名字与这场璀璨的胜利。",
            ],
            "success": [
                f"塔罗正位应验——{formula}（{label}）。{t_part}你以凡人之躯轻巧拨动了宿命的琴弦。",
                f"迷雾向两侧退散，「{node_title}」如预言般奏效，而远方的鼓声已悄然渐近。",
            ],
            "twist": [
                f"命运的纺车微微打滑了半圈！「{node_title}」并未坠入深渊，却悄然编织出一条更为诡谲的紫罗兰分支。",
                f"星盘闪烁着暧昧的微光：{formula}。福祸已然纠缠，请小心迎接下一幕的回响。",
            ],
            "backfire": [
                f"塔罗逆位降临！{formula}（{label}），「{node_title}」引爆了一场连月亮都捂住眼睛的戏剧性坍缩。",
                f"莫要悲伤，旅人。最轰烈的社死乐章，往往正是传奇史诗最难忘的序曲。",
            ],
        },
    }
    n_pool = pools.get(narrator_id, pools["laplace"])
    candidates = n_pool.get(tier, n_pool["twist"])
    fresh = [c for c in candidates if c != prev_comment] or candidates
    return {
        "ok": True,
        "narrator_id": narrator["id"],
        "display_name": narrator["display_name"],
        "dm_comment": random.choice(fresh),
    }


def select_ending(stats: dict, history_path: list[dict], talents: list[dict], turn_index: int, narrator_id: str) -> dict:
    absurd = stats["absurdity"]
    legend = stats["legend"]
    sanity = stats["sanity"]
    luck = stats["luck"]

    all_text = " ".join(str(h.get("action_text", "")) + " " + str(h.get("node_title", "")) for h in history_path)
    all_text += " " + " ".join(str(t.get("name", "")) for t in talents if isinstance(t, dict))

    chosen = None
    if absurd >= 82 and legend >= 72:
        chosen = ENDINGS_POOL[0]
    elif any(k in all_text for k in ("鸽", "猫", "胖橘", "白鸽", "小鱼干", "鸟")) and absurd >= 50:
        chosen = ENDINGS_POOL[1]
    elif sanity <= 28:
        chosen = ENDINGS_POOL[4]
    elif absurd >= 85:
        chosen = ENDINGS_POOL[3]
    elif legend >= 78:
        chosen = ENDINGS_POOL[2]
    elif luck >= 75:
        chosen = ENDINGS_POOL[5]
    elif sanity >= 62:
        chosen = ENDINGS_POOL[9]
    else:
        chosen = random.choice(ENDINGS_POOL[6:])

    score = int(absurd * 0.36 + legend * 0.36 + luck * 0.16 + (100 - abs(50 - sanity)) * 0.12)
    if score >= 80:
        rank = "SSS"
    elif score >= 69:
        rank = "SS"
    elif score >= 58:
        rank = "S"
    elif score >= 46:
        rank = "A"
    else:
        rank = "B"

    narrator = NARRATORS_BY_ID.get(narrator_id, NARRATORS[0])
    return {
        "ending_id": chosen["id"],
        "ending_title": chosen["title"],
        "rank": rank,
        "amplification": compute_amplification(stats, max(turn_index, 1)),
        "final_headline": chosen["headline"],
        "epilogue": f"{chosen['epilogue']} —— {narrator['display_name']}",
        "crest_type": chosen["crest_type"],
        "score": score,
    }


# ============================================================
# 4. Rich Offline Dynamic Butterfly Domino Engine
# ============================================================

def _classify_intent(action_text: str) -> str:
    low = action_text.lower()
    if any(k in low for k in ("鸽", "猫", "狗", "鸟", "鱼", "植物", "花", "树", "喂")):
        return "creature"
    if any(k in low for k in ("黑客", "手机", "蓝牙", "wifi", "投影", "电脑", "发", "群", "直播", "拍", "视频", "代码", "按钮", "重启", "语音")):
        return "cyber"
    if any(k in low for k in ("唱", "跳", "舞", "演", "鞠躬", "跪", "喊", "哭", "诗", "配音", "行为艺术", "脱")):
        return "perform"
    if any(k in low for k in ("吃", "喝", "泡面", "奶茶", "咖啡", "煎饼", "炸鸡", "牛排", "辣椒", "塞", "请客", "红包")):
        return "food"
    if any(k in low for k in ("骗", "唬", "测试", "机密", "绝密", "卧底", "解释", "报告", "汇报", "砍价", "谈", "说", "问", "道歉")):
        return "bluff"
    if any(k in low for k in ("扔", "砸", "摔", "踹", "拍", "打", "撞", "冲", "撕", "泼", "掀", "拧")):
        return "physical"
    if any(k in low for k in ("躲", "溜", "逃", "藏", "装睡", "闭眼", "退", "撤", "走", "门", "悄悄")):
        return "stealth"
    return "wild"


def _shorten_action(action_text: str, max_len: int = 16) -> str:
    s = re.sub(r"\s+", " ", (action_text or "").strip()).strip("，。！？!?,.「」『』")
    if len(s) <= max_len:
        return s or "神秘操作"
    return s[:max_len] + "…"


def _extract_nouns(scenario: dict) -> list[str]:
    nouns = scenario.get("domain_nouns")
    if isinstance(nouns, list) and len(nouns) >= 3:
        return [str(n) for n in nouns]
    title = str(scenario.get("title", "日常现场"))
    return ["在场路人", "围观群众", title[:6], "附近保安", "热心网友", "全城热搜"]


def _build_node_title(intent: str, tier: str, talent_match: dict | None, action_text: str) -> str:
    if talent_match and tier in ("crit_success", "success"):
        talent_short_map = {
            "pigeon_whisperer": "鸽语",
            "thursday_chosen": "疯狂周四",
            "poker_bluff": "胡说八道",
            "time_noodle": "泡面领主",
            "cat_creditor": "橘猫讨债",
            "coincidence_magnet": "离谱巧合",
            "wifi_empath": "路由共情",
            "square_dance_aura": "广场领舞",
            "static_max": "万伏静电",
            "bargain_god": "砍价宗师",
            "lucid_sleepwalk": "微操梦游",
            "plant_gossip": "绿植八卦",
            "spicy_engine": "特辣引擎",
            "meme_historian": "烂梗考古",
            "polite_nemesis": "礼貌反杀",
            "lost_and_found": "兜里掏宝",
            "quantum_wallet": "量子硬币",
            "butterfly_sneeze": "喷嚏风暴",
            "grandma_favorite": "长辈撑腰",
            "deja_vu_spoiler": "既视剧透",
            "local_rain": "局部暴雨",
            "mic_magnet": "社死追光",
            "truth_hiccup": "真话打嗝",
            "gps_dimension": "四维路痴",
        }
        short_t = talent_short_map.get(talent_match.get("id", ""), talent_match["name"][:4])
        suffixes = {
            "creature": "生灵大军",
            "cyber": "信号神迹",
            "perform": "封神名场面",
            "food": "香迷糊全场",
            "bluff": "唬住权威",
            "physical": "偏转因果",
            "stealth": "丝滑入后台",
            "wild": "炸穿脚本",
        }
        return f"{short_t}·{suffixes.get(intent, '改写走向')}"[:13]

    clean = re.sub(r"[，。！？!?,.「」『』\s]+", "", action_text)
    short_act = clean[:6] or "神来之笔"
    tier_tags = {
        "crit_success": ["神级反转", "奇迹收场"],
        "success": ["意外奏效", "反客为主"],
        "twist": ["离谱跑偏", "画风突变"],
        "backfire": ["大型社死", "当场翻车"],
    }
    tag = random.choice(tier_tags.get(tier, tier_tags["twist"]))
    return f"{short_act}→{tag}"[:13]


def _make_suggestions(scenario: dict, talents: list[dict], turn_index: int, used_talent_id: str = "") -> list[str]:
    nouns = _extract_nouns(scenario)
    actor = random.choice(nouns[:3])
    # Pick a talent suggestion (prefer one not just triggered)
    t_pool = [t for t in talents if isinstance(t, dict) and t.get("id") != used_talent_id] or talents
    t_sug = ""
    if t_pool:
        pick = random.choice(t_pool)
        canonical = TALENTS_BY_ID.get(str(pick.get("id", "")))
        if canonical and canonical.get("suggestion"):
            t_sug = canonical["suggestion"]
        else:
            t_sug = f"趁混乱全力触发天赋【{pick.get('name', '神秘直觉')}】，把局面彻底扭向荒诞高潮"

    if turn_index <= 2:
        pool_a = [
            f"继续加码嘴硬，指着{actor}宣布『其实这一切都在我的 B 计划之内』",
            f"反向求助现场最不起眼的围观者，许诺请一杯奶茶换对方作伪证",
            f"把锅优雅地甩给空气里的电磁干扰，顺手掏手机录一段第一视角 vlog",
        ]
        pool_c = [
            "干脆躺平举起双手喊『我摊牌了』，看看现场哪个聪明人会替你脑补高深理由",
            "借口去接一通虚构的『联合国紧急来电』，趁所有人愣神悄悄摸向奇怪的侧门",
            "当众发起一场严肃的五人投票，把刚才的乌龙包装成全民互动实验",
        ]
    else:
        pool_a = [
            "直接对着赶来的镜头深情朗诵一句中二宣言，强行把黑历史洗成艺术史",
            "趁两边大人物互相对线，悄悄按下刚才露出的那个闪红光神秘按钮",
            "提议把整件事打包成年度特别节目，当场给在场所有人分配角色台词",
        ]
        pool_c = [
            "用一本正经的学术腔调现场复盘三分钟，要求大家把刚才的闹剧记入会议纪要",
            "深吸一口气把场面彻底交还给运气，随机指着视野里最离谱的东西喊『就是它』",
            "掏出最朴素的善意分给全场一人一颗糖，试图用人类温情强行刹住混沌风暴",
        ]

    return [random.choice(pool_a), t_sug or random.choice(pool_c), random.choice(pool_c)]


def run_offline_turn(
    narrator_id: str,
    scenario: dict,
    talents: list[dict],
    history_path: list[dict],
    action_text: str,
    turn_index: int,
    max_turns: int,
    current_stats: dict,
    force_finale: bool = False,
    intervention: str = "none",
    forced_talent_id: str = "",
) -> dict:
    narrator = NARRATORS_BY_ID.get(narrator_id, NARRATORS[0])
    nouns = _extract_nouns(scenario)
    noun_a = nouns[0]
    noun_b = nouns[1 % len(nouns)]
    noun_c = nouns[min(2, len(nouns) - 1)]
    noun_crowd = nouns[-1]

    if intervention == "force_talent":
        talent_match = force_select_talent(talents, forced_talent_id)
    else:
        talent_match = detect_talent_resonance(
            action_text,
            talents,
            f"{scenario.get('title', '')} {scenario.get('opening_scene', '')}",
        )
    dice = roll_d20(talent_match, current_stats, intervention)
    tier = dice["tier"]
    intent = _classify_intent(action_text)
    short_act = _shorten_action(action_text, 18)

    # ---- Step 1: Micro-Ripple (微澜) ----
    if talent_match:
        flavor = random.choice(talent_match["effect_flavors"])
        if tier in ("crit_success", "success"):
            step1 = f"你果断使出「{short_act}」。{flavor} 现场瞬间被你的气场震住半拍！"
        elif tier == "twist":
            step1 = f"你试图「{short_act}」，却意外引爆【{talent_match['name']}】的副作用！{flavor}"
        else:
            step1 = f"「{short_act}」刚出手就踩了香蕉皮！【{talent_match['name']}】反向暴走——{flavor} 可惜准星全歪向了最要命的方向。"
    else:
        intent_step1 = {
            "creature": f"你朝着现场施展「{short_act}」，空气里的动物和植物似乎真听懂了半句，齐刷刷转过头盯住{noun_a}。",
            "cyber": f"「{short_act}」刚一落地，电子信号瞬间发出一串欢快又诡异的蜂鸣，连带着{noun_b}一起跳出了谁也没设定的页面。",
            "perform": f"你毫无包袱地演完「{short_act}」，那股突破天际的信念感把{noun_a}当场看呆，忘了自己原本要发作的台词。",
            "food": f"你掏出美食来了一招「{short_act}」，霸道的香味穿透尴尬结界，{noun_a}和旁边围观者的目光不约而同粘在了你手上。",
            "bluff": f"你压低声线抛出「{short_act}」，逻辑漏洞大得能开过卡车，偏偏语气稳如泰山，反倒让{noun_a}陷入了剧烈自我怀疑。",
            "physical": f"你干脆利落来了记「{short_act}」，微小动能经过桌面边缘诡异折射，精准擦过{noun_b}弹向了人群盲区。",
            "stealth": f"你施展「{short_act}」试图悄悄淡出画面，却偏偏在转角和端着托盘的{noun_c}打了个尴尬又戏剧性的照面。",
            "wild": f"你甩出一记谁也猜不到的「{short_act}」，在场所有人 CPU 同时卡顿两秒，空气中安静得能听见命运齿轮卡痰。",
        }
        step1 = intent_step1[intent]
        if tier == "backfire":
            step1 += f" 偏偏最后半秒脚下一滑，声势直接倒扣在了自己头上！"
        elif tier == "crit_success":
            step1 += f" 更离谱的是，动作姿态精准到像是提前彩排了三十遍！"

    # ---- Step 2: Cross-domain Ripple (扩散) ----
    mid_templates = {
        "crit_success": [
            f"谁料这股连锁反应像多米诺一样撞开了隐藏彩蛋——隔壁原本来看热闹的{noun_c}突然激动鼓掌，声称自己苦寻半年的破局灵感就在你刚刚的动作里！",
            f"更妙的是，混乱中{noun_b}滚落的位置恰好遮住了原本最要命的证据，反而顺手把一位潜伏在暗处的真正甩锅侠推到了灯光正中央。",
            f"在场围观者纷纷举起手机连拍，三分钟内就把你捧成了『临危不乱的民间奇才』，连原本准备追责的{noun_a}都默默把话咽了回去并递来名片。",
        ],
        "success": [
            f"微妙的余波很快顺着人群悄悄扩散：{noun_a}误以为你背后站着某种神秘靠山，说话音量瞬间下降了八度，还主动帮着圆起了场。",
            f"一名路过的外卖小哥和保洁大叔顺嘴插了两句神助攻，硬生生把你随口一提的离谱设定坐实成了『本区公开秘密』。",
            f"监控死角里的一个小误会被越传越神，等传到走廊尽头时，大家已经坚信你是一位低调深藏不露的跨界扫地僧。",
        ],
        "twist": [
            f"可惜蝴蝶翅膀偏了三度：事情确实没往坏处塌，却诡异地拐进了一条新频道——一位路过的自媒体博主把全程当成了沉浸式整活剧本疯狂转发！",
            f"就在所有人准备松口气时，角落里的广播或提示音不合时宜地响了一句，让{noun_a}的表情从震惊切换成了狂热的崇拜，误会彻底翻篇又升级。",
            f"你意外解决掉了眼前的小麻烦，却不小心触发了连锁的『好人好事通报机制』，三方不同立场的人同时开始对你提出离谱的合作请求。",
        ],
        "backfire": [
            f"连锁事故沿着最短路径一路狂飙：先是{noun_b}精准滚进尴尬角落，接着不知谁按错的免提键把刚才最离谱的一句话放大了十倍广播给整层楼！",
            f"原本想掩盖的小失误经过三人传话彻底变了味——现在不仅{noun_a}黑了脸，连隔壁不知情的部门都拉响了『神秘危机演练』铃声。",
            f"社死余波呈指数级扩散，你的剪影已经被热心群众火速截成高清表情包，配文『当代人类的终极松弛感』正在飞速刷屏。",
        ],
    }
    step2 = random.choice(mid_templates[tier])

    # ---- Step 3: Butterfly Storm (风暴 - scales by turn_index!) ----
    scale_idx = clamp(turn_index, 1, 5)
    scale_storms = {
        1: [
            f"整栋楼的茶水间与电梯群瞬间炸锅，大家开始疯狂竞猜今天是不是公司偷偷安排的整蛊真人秀，连楼下咖啡店都推出了你的同名特调。",
            f"仅仅十分钟，本街区三个邻居群就已经拼凑出五个互相矛盾却同样离谱的版本，而你恰好被推举为神秘事件唯一知情代言人。",
            f"原本平静如水的日常时间线在此刻裂开一道金缝：现场保安队长默默掏出对讲机汇报『目标区域出现不可预测之人才』。",
        ],
        2: [
            f"风暴溢出建筑外墙，迅速爬上同城热搜第 17 位！两家毫无关系的商家竟连夜蹭起你的热度发公告，局面彻底脱离了个人可控范围。",
            f"附近写字楼与校园论坛同时开帖实时追踪，连电视台民生频道的实习记者都已经打着车火速赶往现场想要做一期独家连线。",
            f"一只不知从哪儿冒出来的民间兴趣社团连夜印好了『向你致敬』的横幅，整条街的路人都在交头接耳期待你的下一个惊人之举。",
        ],
        3: [
            f"全城交通广播竟然顺带插播了由你引发的奇观快讯！某知名教授在公开讲座上暂停 PPT，当场把这一连串离谱因果列为最新博弈论案例。",
            f"蝴蝶效应跨过城市界限，意外撞翻了一位远在百公里外的网红导演直播间——他激动得当场宣布要买下你今天的荒诞故事版权。",
            f"市政热线意外接到 42 通『问刚才那场行为艺术下次什么时候开演』的咨询电话，你俨然已经成了本城活生生的都市奇谈主角。",
        ],
        4: [
            f"事件正式冲上全网热榜前三！外网译制组甚至连夜给你配上了史诗电影字幕，全球数百万网友在线押注你的最终结局会往哪个次元拐弯。",
            f"一个极其严肃的国际学术研讨会突然中断议程，专家们盯着大屏上那条离谱却自洽的因果链陷入了长达两分钟的灵魂沉思。",
            f"就连气象台今晚的天气预报结尾，主播都忍不住憋笑补充了一句：『明天局部晴转多云，建议市民出行避开某位混沌中心当事人。』",
        ],
        5: [
            f"历史在此刻完成了荒诞的闭合！你早上那一次看似微小的脑洞振翅，历经五幕疯狂共振后终于掀起了改写所有人记忆的终极蝴蝶海啸。",
            f"全网、街头、学术界与神秘动物线在最后一秒奇妙交汇，共同拼出了一幅足以载入《人类迷惑行为与浪漫奇迹大辞典》的史诗画面。",
            f"宇宙观测台的所有警报灯在同时闪烁后归于柔和金光——恭喜，你的世界线已被正式认证为『概率论最狂野的艺术品』。",
        ],
    }
    step3 = random.choice(scale_storms[scale_idx])

    butterfly_chain = [
        {"stage": "微澜", "text": step1},
        {"stage": "扩散", "text": step2},
        {"stage": "风暴", "text": step3},
    ]

    # ---- Stat Deltas ----
    delta_map = {
        "crit_success": (random.randint(18, 25), random.randint(18, 26), random.randint(-6, 8), random.randint(10, 18)),
        "success": (random.randint(14, 21), random.randint(10, 18), random.randint(-8, 4), random.randint(4, 11)),
        "twist": (random.randint(17, 26), random.randint(4, 14), random.randint(-14, -4), random.randint(-6, 8)),
        "backfire": (random.randint(20, 29), random.randint(-8, 6), random.randint(-20, -10), random.randint(-14, -5)),
    }
    d_abs, d_leg, d_san, d_luck = delta_map[tier]
    if talent_match and talent_match.get("is_curse"):
        d_abs += 5
        d_san -= 4
    if intervention == "chaos_boost":
        d_abs = int(round(d_abs * 1.6))
        d_leg = int(round(d_leg * 1.6))
        d_san = int(round(d_san * 1.5))
        d_luck = int(round(d_luck * 1.6))
        step3 = f"【混沌风暴×1.6】{step3}"
        butterfly_chain[2]["text"] = step3

    new_stats = {
        "absurdity": clamp(int(current_stats.get("absurdity", 20)) + d_abs, 0, 100),
        "legend": clamp(int(current_stats.get("legend", 15)) + d_leg, 0, 100),
        "sanity": clamp(int(current_stats.get("sanity", 75)) + d_san, 0, 100),
        "luck": clamp(int(current_stats.get("luck", 55)) + d_luck, 0, 100),
    }

    # ---- Headline & DM Comment ----
    headline_templates = {
        "crit_success": [
            f"《奇迹快报》一句「{short_act}」竟引发五重神级反转，专家称概率低于中十次头奖",
            f"《全网沸腾》{noun_a}当场沉默三秒后起立鼓掌：今天的剧本谁来写都没他离谱！",
        ],
        "success": [
            f"《荒诞快报》当事人凭「{short_act}」丝滑化险为夷，顺带把{noun_crowd}整不会了",
            f"《都市奇闻》一次看似胡来的日常操作，意外解锁了全场最体面的隐藏路线",
        ],
        "twist": [
            f"《离谱速递》原本的危机没爆炸，但「{short_act}」顺手点燃了另一条神奇热搜",
            f"《吃瓜前线》现场群众表示完全没看懂发生了什么，但一致认为非常值得转发",
        ],
        "backfire": [
            f"《社死日报》紧急插播！「{short_act}」触发史诗级连锁翻车，表情包已全网疯传",
            f"《痛心疾首》好消息：你成功转移了大家的注意力；坏消息：全转向你本人了！",
        ],
    }
    headline = random.choice(headline_templates[tier])

    opener = random.choice(narrator["openers"])
    closer = random.choice(narrator["closers"])
    talent_note = f"而且居然精确卡中了【{talent_match['name']}】的共鸣线！" if talent_match else ""
    dm_comment = f"{opener} 本轮检定打出 {dice['formula']}（{dice['label']}）。{talent_note}{closer}"

    node_title = _build_node_title(intent, tier, talent_match, action_text)

    # ---- Next Dilemma & Finale Check ----
    full_history = list(history_path) + [{"action_text": action_text, "node_title": node_title}]
    is_finale = bool(
        force_finale
        or turn_index >= max_turns
        or new_stats["sanity"] <= 4
        or (turn_index >= 3 and new_stats["absurdity"] >= 99)
    )

    if is_finale:
        next_dilemma = "混沌振幅已达到临界奇点——世界线即将收束，你的荒诞人生终局档案已生成！"
        suggested_actions = []
        ending = select_ending(new_stats, full_history, talents, turn_index, narrator_id)
    else:
        dilemma_pool = [
            f"烟尘未散，【媒体直播镜头】与一位表情高深莫测的【神秘负责人】同时朝你走了过来——他们都急着要你为刚才的「{short_act}」给出一个官方解释！",
            f"风波刚升级，原本站在对立面的{noun_a}突然压低声音凑到你耳边说：『别装了，其实我也有个更离谱的秘密想和你做笔交易……』",
            f"就在此时，现场最显眼的那块屏幕/通知突然弹出倒计时 60 秒的新警报——所有围观者的目光刷地一下全锁在了你的手上！",
            f"两股完全不同的热心力量同时冲上前想把你架走：一边想请你去当行业顾问，另一边想拉你立刻再演一遍刚才的名场面！",
        ]
        next_dilemma = random.choice(dilemma_pool)
        suggested_actions = _make_suggestions(
            scenario,
            talents,
            turn_index,
            talent_match["id"] if talent_match else "",
        )
        ending = None

    return {
        "ok": True,
        "mode": "offline",
        "is_real_ai": False,
        "turn_index": turn_index,
        "dice": dice,
        "triggered_talent": (
            {
                "id": talent_match["id"],
                "name": talent_match["name"],
                "rarity": talent_match["rarity"],
                "category": talent_match["category"],
                "bonus": talent_match["bonus"],
                "matched_word": talent_match["matched_word"],
            }
            if talent_match
            else None
        ),
        "node_title": node_title,
        "butterfly_chain": butterfly_chain,
        "headline": headline,
        "dm_comment": dm_comment,
        "stat_deltas": {
            "absurdity": d_abs,
            "legend": d_leg,
            "sanity": d_san,
            "luck": d_luck,
        },
        "stats": new_stats,
        "amplification": compute_amplification(new_stats, turn_index, intervention == "chaos_boost"),
        "next_dilemma": next_dilemma,
        "suggested_actions": suggested_actions,
        "is_finale": is_finale,
        "ending": ending,
    }


# ============================================================
# 5. Real AI Prompt Builder & Adapters (Bridge + API)
# ============================================================

def build_turn_prompt(
    narrator: dict,
    scenario: dict,
    talents: list[dict],
    history_path: list[dict],
    action_text: str,
    turn_index: int,
    max_turns: int,
    current_stats: dict,
    dice: dict,
    talent_match: dict | None,
    force_finale: bool = False,
) -> str:
    talent_lines = []
    for t in talents[:3]:
        if isinstance(t, dict) and t.get("name"):
            talent_lines.append(f"- [{t.get('rarity', 'SR')}] {t.get('name')}: {t.get('desc', '')}")
    talents_block = "\n".join(talent_lines) or "- 无特殊天赋"

    history_lines = []
    for h in history_path[-8:]:
        if isinstance(h, dict):
            history_lines.append(
                f"第{h.get('turn_index', '?')}幕「{h.get('node_title', '')}」"
                f"（玩家操作：{str(h.get('action_text', ''))[:60]} → 结果：{str(h.get('summary', ''))[:90]}）"
            )
    history_block = "\n".join(history_lines) or "（这是开局第 1 幕，尚无历史事件）"

    resonance_line = (
        f"【本轮共鸣天赋】{talent_match['name']}（+{talent_match['bonus']}，触发点：{talent_match['matched_word']}），请在连锁里体现它的离谱威力！"
        if talent_match
        else "【本轮共鸣天赋】无明显直接触发"
    )
    finale_note = (
        "【重要】本幕是终局收束幕！请将 is_finale 设为 true 并完整填写 ending 字段，给出极具仪式感又爆笑的荒诞终局！"
        if (force_finale or turn_index >= max_turns)
        else f"当前为第 {turn_index} / {max_turns} 幕，请按回合递增放大蝴蝶效应尺度（1=现场、2=街区、3=全城、4=全网、5=世界线收束）。"
    )

    return (
        "你正在主持一款名为《蝴蝶效应·荒诞人生模拟器》的互动跑团网页游戏。\n"
        f"【主持人人设】{narrator['persona_prompt']}\n"
        f"【开局剧本】{scenario.get('title', '')}：{scenario.get('opening_scene', '')}\n"
        f"【玩家已装备的 3 个怪诞天赋】\n{talents_block}\n"
        f"【当前世界线历史因果路径（仅含当前分支，若已分叉请忽略其他平行世界）】\n{history_block}\n"
        f"【当前四维指数】荒诞={current_stats.get('absurdity', 20)} 传奇={current_stats.get('legend', 15)} 理智SAN={current_stats.get('sanity', 75)} 气运={current_stats.get('luck', 55)}\n"
        f"【玩家本轮自由输入的骚操作】{action_text[:280]}\n"
        f"【系统权威 D20 检定结果】{dice['formula']} → 档位：{dice['label']}（{dice['tier']}）\n"
        f"{resonance_line}\n"
        f"{finale_note}\n\n"
        "【输出要求】\n"
        "请只输出一个严格合法的 JSON 对象（不要 markdown 解释文字），字段必须如下：\n"
        "{\n"
        '  "node_title": "6~12字精炼因果节点标题，用于因果树节点展示",\n'
        '  "butterfly_chain": [\n'
        '    {"stage": "微澜", "text": "30~60字：玩家操作的直接物理/社交反应，生动有画面感"},\n'
        '    {"stage": "扩散", "text": "35~70字：意想不到的跨界中端连锁反应，逻辑荒诞却丝滑"},\n'
        '    {"stage": "风暴", "text": "40~80字：远端蝴蝶风暴，随幕数升级到街区/全城/全网/历史级"}\n'
        "  ],\n"
        '  "headline": "一句《荒诞快报》爆笑新闻标题",\n'
        '  "dm_comment": "符合主持人人设口癖的45~95字点评",\n'
        '  "stat_deltas": {"absurdity": 10到28整数, "legend": -10到26整数, "sanity": -20到10整数, "luck": -12到18整数},\n'
        '  "next_dilemma": "若非终局，承接本轮风暴给出的新棘手/离谱局面（45~90字）",\n'
        '  "suggested_actions": ["一条机智操作", "一条联动玩家天赋的离谱操作", "一条作死发疯操作"],\n'
        f'  "is_finale": {"true" if (force_finale or turn_index >= max_turns) else "false"},\n'
        '  "ending": null 或 {"ending_title": "带emoji的4~12字结局称号", "rank": "SSS/SS/S/A/B", "final_headline": "终局头条", "epilogue": "90~140字终局判词", "crest_type": "cosmic/crown/paradox/fame/chaos"}\n'
        "}"
    )


def normalize_turn_result(
    parsed: dict,
    mode: str,
    turn_index: int,
    max_turns: int,
    current_stats: dict,
    dice: dict,
    talent_match: dict | None,
    history_path: list[dict],
    action_text: str,
    talents: list[dict],
    narrator_id: str,
    force_finale: bool = False,
) -> dict:
    chain_raw = parsed.get("butterfly_chain")
    stages = ["微澜", "扩散", "风暴"]
    butterfly_chain = []
    if isinstance(chain_raw, list):
        for i, item in enumerate(chain_raw[:3]):
            if isinstance(item, dict) and item.get("text"):
                butterfly_chain.append({
                    "stage": str(item.get("stage") or stages[min(i, 2)])[:6],
                    "text": str(item.get("text")).strip()[:200],
                })
            elif isinstance(item, str) and item.strip():
                butterfly_chain.append({"stage": stages[min(i, 2)], "text": item.strip()[:200]})
    while len(butterfly_chain) < 3:
        st = stages[len(butterfly_chain)]
        butterfly_chain.append({"stage": st, "text": f"「{_shorten_action(action_text, 12)}」引发的{st}正在暗中扩散，所有人都预感到事情远未结束。"})

    def _safe_int(val, default: int, lo: int, hi: int) -> int:
        try:
            return clamp(int(round(float(val))), lo, hi)
        except Exception:
            return default

    d_in = parsed.get("stat_deltas") if isinstance(parsed.get("stat_deltas"), dict) else {}
    d_abs = _safe_int(d_in.get("absurdity"), 18, 5, 35)
    d_leg = _safe_int(d_in.get("legend"), 12, -15, 30)
    d_san = _safe_int(d_in.get("sanity"), -6, -25, 15)
    d_luck = _safe_int(d_in.get("luck"), 2, -18, 20)

    new_stats = {
        "absurdity": clamp(int(current_stats.get("absurdity", 20)) + d_abs, 0, 100),
        "legend": clamp(int(current_stats.get("legend", 15)) + d_leg, 0, 100),
        "sanity": clamp(int(current_stats.get("sanity", 75)) + d_san, 0, 100),
        "luck": clamp(int(current_stats.get("luck", 55)) + d_luck, 0, 100),
    }

    node_title = str(parsed.get("node_title") or _shorten_action(action_text, 12)).strip()[:16]
    headline = str(parsed.get("headline") or f"《荒诞快报》{node_title}引发全城热议！").strip()[:100]
    dm_comment = str(parsed.get("dm_comment") or f"检定 {dice['formula']}（{dice['label']}），这一幕绝对值得记入观测档案！").strip()[:220]

    sug_raw = parsed.get("suggested_actions")
    suggested_actions = []
    if isinstance(sug_raw, list):
        for s in sug_raw[:3]:
            st = str(s).strip()
            if st:
                suggested_actions.append(st[:90])

    is_finale = bool(
        force_finale
        or parsed.get("is_finale") is True
        or turn_index >= max_turns
        or new_stats["sanity"] <= 4
    )

    ending = None
    if is_finale:
        e_in = parsed.get("ending") if isinstance(parsed.get("ending"), dict) else None
        full_history = list(history_path) + [{"action_text": action_text, "node_title": node_title}]
        fallback_end = select_ending(new_stats, full_history, talents, turn_index, narrator_id)
        if e_in and e_in.get("ending_title"):
            rank = str(e_in.get("rank", fallback_end["rank"])).upper().strip()
            if rank not in ("SSS", "SS", "S", "A", "B"):
                rank = fallback_end["rank"]
            crest = str(e_in.get("crest_type", fallback_end["crest_type"])).lower().strip()
            if crest not in ("cosmic", "crown", "paradox", "fame", "chaos"):
                crest = fallback_end["crest_type"]
            ending = {
                "ending_id": "ai_ending",
                "ending_title": str(e_in.get("ending_title"))[:24],
                "rank": rank,
                "amplification": compute_amplification(new_stats, turn_index),
                "final_headline": str(e_in.get("final_headline") or headline)[:100],
                "epilogue": str(e_in.get("epilogue") or fallback_end["epilogue"])[:280],
                "crest_type": crest,
                "score": fallback_end["score"],
            }
        else:
            ending = fallback_end
        next_dilemma = "混沌振幅已抵达收束奇点，请查阅你的荒诞人生终局报告！"
        suggested_actions = []
    else:
        next_dilemma = str(parsed.get("next_dilemma") or "新的离谱局面已然浮现，在场所有目光再次聚焦到了你的身上！").strip()[:200]
        while len(suggested_actions) < 3:
            suggested_actions.append("顺着刚才的离谱气势继续一本正经地加码表演")

    return {
        "ok": True,
        "mode": mode,
        "is_real_ai": mode in ("bridge", "api"),
        "turn_index": turn_index,
        "dice": dice,
        "triggered_talent": (
            {
                "id": talent_match["id"],
                "name": talent_match["name"],
                "rarity": talent_match["rarity"],
                "category": talent_match["category"],
                "bonus": talent_match["bonus"],
                "matched_word": talent_match["matched_word"],
            }
            if talent_match
            else None
        ),
        "node_title": node_title,
        "butterfly_chain": butterfly_chain,
        "headline": headline,
        "dm_comment": dm_comment,
        "stat_deltas": {
            "absurdity": d_abs,
            "legend": d_leg,
            "sanity": d_san,
            "luck": d_luck,
        },
        "stats": new_stats,
        "amplification": compute_amplification(new_stats, turn_index, intervention == "chaos_boost"),
        "next_dilemma": next_dilemma,
        "suggested_actions": suggested_actions[:3],
        "is_finale": is_finale,
        "ending": ending,
    }


def run_bridge_turn(prompt: str) -> tuple[bool, dict | str]:
    ensure_bridge_hub_silent()
    status = check_bridge_status()
    if not status["hub_running"]:
        return False, "本地 Edge Gemini 桥接服务未启动。请确认本机已安装 edge-gemini-bridge，或先切换到「API 极速」/「本地引擎」模式。"
    if not status["connected"]:
        return False, "未检测到 Edge 中已打开并登录的 Gemini 标签页。请先手动在 Edge 打开 gemini.google.com，或切到「API 极速」/「本地引擎」模式。"

    try:
        code, res = http_json(
            "POST",
            f"{BRIDGE_HUB_URL}/client/dispatch",
            payload={"type": "RUN_PROMPT", "prompt": prompt, "new_chat": True, "timeout": 120.0},
            timeout=130.0,
        )
    except Exception:
        return False, "向 Edge Gemini 桥接发送请求超时或连接断开。请确认 Edge 页面未关闭后重试。"

    if code != 200 or not isinstance(res, dict) or not res.get("ok"):
        err_detail = res.get("error") if isinstance(res, dict) else str(res)
        return False, f"Edge 网页端 Gemini 返回异常：{err_detail or '请检查 Edge 中的 Gemini 页面状态'}"

    try:
        return True, extract_json_payload(str(res.get("text", "")))
    except Exception:
        return False, "网页端 Gemini 这一次没有按固定 JSON 格式返回，请再点一次「扇动翅膀」重试。"


def run_api_turn(prompt: str, api_config: dict | None) -> tuple[bool, dict | str]:
    cfg = api_config or {}
    provider = str(cfg.get("provider", "openai_compat")).strip()
    api_key = str(cfg.get("api_key", "")).strip()
    base_url = str(cfg.get("base_url", "")).strip().rstrip("/")
    model = str(cfg.get("model", "")).strip()

    if not api_key:
        return False, "请先点击右上角「API」填写 API Key（密钥仅保存在本机浏览器，绝不写入代码或日志）。"

    if provider == "gemini":
        model_name = model or "gemini-2.5-flash"
        endpoint = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{urllib.parse.quote(model_name, safe='')}:generateContent?key={urllib.parse.quote(api_key, safe='')}"
        )
        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.9, "responseMimeType": "application/json"},
        }
        try:
            code, data = http_json("POST", endpoint, payload=payload, timeout=60.0)
        except Exception:
            return False, "连接 Gemini API 超时或网络不可达，请检查网络环境或稍后重试。"
        if code != 200 or not isinstance(data, dict):
            return False, f"Gemini API 请求失败（状态码 {code}），请核对 API Key 与模型名是否正确。"
        try:
            raw_reply = data["candidates"][0]["content"]["parts"][0]["text"]
            return True, extract_json_payload(raw_reply)
        except Exception:
            return False, "Gemini 返回内容无法解析为合法 JSON，请再试一次。"

    if not base_url:
        base_url = "https://api.deepseek.com/v1"
    if not model:
        model = "deepseek-chat"
    endpoint = base_url if base_url.endswith("/chat/completions") else f"{base_url}/chat/completions"

    payload = {
        "model": model,
        "temperature": 0.9,
        "messages": [
            {"role": "system", "content": "你只输出严格合法的 JSON 对象，不要包含任何多余说明文字。"},
            {"role": "user", "content": prompt},
        ],
    }
    headers = {"Authorization": f"Bearer {api_key}"}

    try:
        code, data = http_json("POST", endpoint, payload=payload, headers=headers, timeout=60.0)
    except Exception:
        return False, "连接自定义 API 接口超时或地址不可达，请检查 Base URL 与网络状态。"

    if code != 200 or not isinstance(data, dict):
        msg = ""
        if isinstance(data, dict) and isinstance(data.get("error"), dict):
            msg = str(data["error"].get("message", ""))[:120]
        return False, f"API 接口返回错误（状态码 {code}）：{msg or '请检查 API Key、余额或模型名称'}"

    try:
        raw_reply = data["choices"][0]["message"]["content"]
        return True, extract_json_payload(raw_reply)
    except Exception:
        return False, "大模型返回格式不规范，请再点一次「扇动翅膀」重试。"


def build_settle_prompt(narrator: dict, scenario: dict, talents: list[dict], history_path: list[dict], stats: dict) -> str:
    t_str = "、".join(str(t.get("name", "")) for t in talents[:3] if isinstance(t, dict)) or "无"
    h_str = "\n".join(
        f"- 第{h.get('turn_index', '?')}幕「{h.get('node_title', '')}」：{str(h.get('action_text', ''))[:50]}"
        for h in history_path[-8:]
        if isinstance(h, dict)
    ) or "- 刚刚起飞"
    return (
        f"你是《蝴蝶效应·荒诞人生模拟器》主持人：{narrator['persona_prompt']}\n"
        f"请为玩家刚刚提前收束的世界线撰写极具仪式感又爆笑的终局档案。\n"
        f"【开局剧本】{scenario.get('title', '')}\n"
        f"【天赋】{t_str}\n"
        f"【因果轨迹】\n{h_str}\n"
        f"【最终指数】荒诞={stats['absurdity']} 传奇={stats['legend']} 理智={stats['sanity']} 气运={stats['luck']}\n\n"
        "只输出严格合法 JSON：\n"
        '{"ending_title":"带emoji的4~12字称号","rank":"SSS/SS/S/A/B","final_headline":"《终局头条》","epilogue":"90~140字判词","crest_type":"cosmic/crown/paradox/fame/chaos"}'
    )


# ============================================================
# 6. HTTP Server Handler
# ============================================================

class ButterflyHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write(f"[蝴蝶效应模拟器] {self.address_string()} - {fmt % args}\n")

    def _send_bytes(self, code: int, content_type: str, body: bytes):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, code: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send_bytes(code, "application/json; charset=utf-8", body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0 or length > 512_000:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/favicon.ico":
            self._send_bytes(204, "image/x-icon", b"")
            return

        if path in ("/", "/index.html"):
            index_file = STATIC_DIR / "index.html"
            if not index_file.exists():
                self._send_json(404, {"ok": False, "error": "找不到前端首页文件 index.html"})
                return
            self._send_bytes(200, "text/html; charset=utf-8", index_file.read_bytes())
            return

        if path.startswith("/static/"):
            rel = path[len("/static/") :]
            target = (STATIC_DIR / rel).resolve()
            if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.is_file():
                self._send_json(404, {"ok": False, "error": "静态资源不存在"})
                return
            ctype = {
                ".css": "text/css; charset=utf-8",
                ".js": "application/javascript; charset=utf-8",
                ".html": "text/html; charset=utf-8",
                ".svg": "image/svg+xml",
            }.get(target.suffix.lower(), "application/octet-stream")
            self._send_bytes(200, ctype, target.read_bytes())
            return

        if path == "/api/status":
            public_narrators = [
                {
                    "id": n["id"],
                    "name": n["name"],
                    "display_name": n["display_name"],
                    "role": n["role"],
                    "theme_color": n["theme_color"],
                    "style_tag": n["style_tag"],
                }
                for n in NARRATORS
            ]
            public_talents = [
                {
                    "id": t["id"],
                    "name": t["name"],
                    "rarity": t["rarity"],
                    "category": t["category"],
                    "desc": t["desc"],
                    "dice_bonus": t["dice_bonus"],
                    "keywords": t["keywords"][:6],
                }
                for t in TALENTS
            ]
            public_endings = [
                {
                    "id": e["id"],
                    "title": e["title"],
                    "crest_type": e["crest_type"],
                    "unlock_hint": ENDINGS_UNLOCK_HINTS.get(e["id"], "完成一次完整世界线收束"),
                }
                for e in ENDINGS_POOL
            ]
            self._send_json(
                200,
                {
                    "ok": True,
                    "version": VERSION,
                    "max_turns": DEFAULT_MAX_TURNS,
                    "bridge": check_bridge_status(),
                    "narrators": public_narrators,
                    "talents": public_talents,
                    "scenarios": SCENARIOS,
                    "endings_catalog": public_endings,
                },
            )
            return

        if path == "/api/bridge":
            self._send_json(200, {"ok": True, "bridge": check_bridge_status()})
            return

        self._send_json(404, {"ok": False, "error": "接口不存在"})

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        try:
            body = self._read_json()
        except Exception:
            self._send_json(400, {"ok": False, "error": "请求数据格式不正确，请刷新页面后重试。"})
            return

        if parsed.path == "/api/act":
            mode = str(body.get("mode", "offline")).strip()
            if mode not in ("offline", "bridge", "api"):
                self._send_json(400, {"ok": False, "error": "不支持的运行模式。"})
                return

            action_text = str(body.get("action_text", "")).strip()
            if not action_text:
                self._send_json(400, {"ok": False, "error": "先输入一个离谱操作，或点下方灵感胶囊再扇动蝴蝶翅膀！"})
                return

            narrator_id = str(body.get("narrator_id", "laplace")).strip()
            if narrator_id not in NARRATORS_BY_ID:
                narrator_id = "laplace"
            narrator = NARRATORS_BY_ID[narrator_id]

            scenario = body.get("scenario") if isinstance(body.get("scenario"), dict) else SCENARIOS[0]
            if scenario.get("id") in SCENARIOS_BY_ID and not scenario.get("domain_nouns"):
                scenario = SCENARIOS_BY_ID[scenario["id"]]

            talents = body.get("talents") if isinstance(body.get("talents"), list) else []
            history_path = body.get("history_path") if isinstance(body.get("history_path"), list) else []
            try:
                turn_index = clamp(int(body.get("turn_index", 1)), 1, 12)
                max_turns = clamp(int(body.get("max_turns", DEFAULT_MAX_TURNS)), 3, 10)
            except Exception:
                turn_index, max_turns = 1, DEFAULT_MAX_TURNS
            force_finale = bool(body.get("force_finale", False))
            intervention = str(body.get("intervention", "none")).strip()
            if intervention not in ("none", "reroll", "force_talent", "chaos_boost"):
                intervention = "none"
            forced_talent_id = str(body.get("forced_talent_id", "")).strip()

            raw_stats = body.get("current_stats") if isinstance(body.get("current_stats"), dict) else scenario.get("initial_stats", {})
            current_stats = {
                "absurdity": clamp(int(raw_stats.get("absurdity", 20)), 0, 100),
                "legend": clamp(int(raw_stats.get("legend", 15)), 0, 100),
                "sanity": clamp(int(raw_stats.get("sanity", 75)), 0, 100),
                "luck": clamp(int(raw_stats.get("luck", 55)), 0, 100),
            }

            if mode == "offline":
                res = run_offline_turn(
                    narrator_id, scenario, talents, history_path, action_text,
                    turn_index, max_turns, current_stats, force_finale,
                    intervention, forced_talent_id,
                )
                self._send_json(200, res)
                return

            if intervention == "force_talent":
                talent_match = force_select_talent(talents, forced_talent_id)
            else:
                talent_match = detect_talent_resonance(
                    action_text, talents, f"{scenario.get('title', '')} {scenario.get('opening_scene', '')}"
                )
            dice = roll_d20(talent_match, current_stats, intervention)
            prompt = build_turn_prompt(
                narrator, scenario, talents, history_path, action_text,
                turn_index, max_turns, current_stats, dice, talent_match, force_finale,
            )

            if mode == "bridge":
                ok, payload = run_bridge_turn(prompt)
            else:
                ok, payload = run_api_turn(prompt, body.get("api_config"))

            if not ok:
                self._send_json(400, {"ok": False, "error": str(payload)})
                return

            res = normalize_turn_result(
                payload, mode, turn_index, max_turns, current_stats, dice,
                talent_match, history_path, action_text, talents, narrator_id, force_finale,
            )
            self._send_json(200, res)
            return

        if parsed.path == "/api/settle":
            mode = str(body.get("mode", "offline")).strip()
            if mode not in ("offline", "bridge", "api"):
                mode = "offline"
            narrator_id = str(body.get("narrator_id", "laplace")).strip()
            if narrator_id not in NARRATORS_BY_ID:
                narrator_id = "laplace"
            narrator = NARRATORS_BY_ID[narrator_id]
            scenario = body.get("scenario") if isinstance(body.get("scenario"), dict) else SCENARIOS[0]
            talents = body.get("talents") if isinstance(body.get("talents"), list) else []
            history_path = body.get("history_path") if isinstance(body.get("history_path"), list) else []
            raw_stats = body.get("current_stats") if isinstance(body.get("current_stats"), dict) else {}
            stats = {
                "absurdity": clamp(int(raw_stats.get("absurdity", 45)), 0, 100),
                "legend": clamp(int(raw_stats.get("legend", 40)), 0, 100),
                "sanity": clamp(int(raw_stats.get("sanity", 55)), 0, 100),
                "luck": clamp(int(raw_stats.get("luck", 55)), 0, 100),
            }
            turn_index = clamp(int(body.get("turn_index", len(history_path) or 1)), 1, 12)

            if mode == "offline":
                ending = select_ending(stats, history_path, talents, turn_index, narrator_id)
                self._send_json(200, {"ok": True, "mode": "offline", "is_real_ai": False, "ending": ending})
                return

            prompt = build_settle_prompt(narrator, scenario, talents, history_path, stats)
            if mode == "bridge":
                ok, payload = run_bridge_turn(prompt)
            else:
                ok, payload = run_api_turn(prompt, body.get("api_config"))

            if not ok:
                self._send_json(400, {"ok": False, "error": str(payload)})
                return

            fallback = select_ending(stats, history_path, talents, turn_index, narrator_id)
            rank = str(payload.get("rank", fallback["rank"])).upper().strip()
            if rank not in ("SSS", "SS", "S", "A", "B"):
                rank = fallback["rank"]
            crest = str(payload.get("crest_type", fallback["crest_type"])).lower().strip()
            if crest not in ("cosmic", "crown", "paradox", "fame", "chaos"):
                crest = fallback["crest_type"]
            ending = {
                "ending_id": "ai_settle_ending",
                "ending_title": str(payload.get("ending_title") or fallback["ending_title"])[:24],
                "rank": rank,
                "amplification": compute_amplification(stats, turn_index),
                "final_headline": str(payload.get("final_headline") or fallback["final_headline"])[:100],
                "epilogue": str(payload.get("epilogue") or fallback["epilogue"])[:280],
                "crest_type": crest,
                "score": fallback["score"],
            }
            self._send_json(200, {"ok": True, "mode": mode, "is_real_ai": True, "ending": ending})
            return

        if parsed.path == "/api/reroll_dm":
            narrator_id = str(body.get("narrator_id", "laplace")).strip()
            if narrator_id not in NARRATORS_BY_ID:
                narrator_id = "laplace"
            tier = str(body.get("tier", "twist")).strip()
            if tier not in ("crit_success", "success", "twist", "backfire"):
                tier = "twist"
            res = reroll_dm_comment(
                narrator_id,
                tier,
                str(body.get("formula", "D20")),
                str(body.get("label", "命运已定")),
                str(body.get("node_title", "未知转折"))[:20],
                str(body.get("talent_name", ""))[:20],
                str(body.get("prev_comment", "")),
            )
            self._send_json(200, res)
            return

        self._send_json(404, {"ok": False, "error": "接口不存在"})


def main():
    parser = argparse.ArgumentParser(description="蝴蝶效应·荒诞人生模拟器 v2.0 本地服务（零依赖 Python 3.12）")
    parser.add_argument("--host", default="127.0.0.1", help="监听地址（默认 127.0.0.1）")
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("PORT", str(DEFAULT_PORT))),
        help=f"端口（默认 {DEFAULT_PORT}）",
    )
    args = parser.parse_args()

    try:
        server = ThreadingHTTPServer((args.host, args.port), ButterflyHandler)
    except OSError as exc:
        print(
            f"[启动失败] 端口 {args.port} 可能已被占用（详情：{exc}）。"
            "可改用 python server.py --port 8799 启动。",
            flush=True,
        )
        sys.exit(1)

    print("==========================================")
    print(f"  蝴蝶效应·荒诞人生模拟器 v{VERSION} 已启动！")
    print(f"  浏览器访问: http://{args.host}:{args.port}")
    print("  按 Ctrl+C 可随时关闭服务")
    print("==========================================", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n正在关闭蝴蝶效应模拟器服务...", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
