// SolovBrowser iOS — 索洛夫瀏覽器 iPhone 移植版
// 目標:iPhone 8 Plus / iOS 16.7.16 / Dopamine 無根越獄(rootless deb)
// 原生 UIKit + UIWebView 重寫（WKWebView 的網頁程序在越獄平台 App 會被系統終止）;桌面 exe 版(Electron)不受影響。
// 保留:多分頁、書籤、歷史、擴充套件(使用者腳本)、頁面尋找、下載、
//       AI 助手(BYOK)、開發者工具子集、追蹤器攔截、雙頁分割。
// 移除(iOS 16 WKWebView 無法正常運作):.onion/Tor(無代理 API)、無頭模式、
//       網路請求紀錄、裝置模擬、視窗版面自訂、快速鍵。
#import "headers.h"

// ---------------------------------------------------------------- helpers
static NSString *SBTrim(NSString *s) {
    if (!s) return @"";
    return [s stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
}
static NSString *SBDataDir(void) {
    NSString *dir = @"/var/mobile/SolovBrowser";
    [[NSFileManager defaultManager] createDirectoryAtPath:dir
        withIntermediateDirectories:YES attributes:nil error:nil];
    return dir;
}
static id SBLoadJSON(NSString *name, id fallback) {
    NSString *path = [SBDataDir() stringByAppendingString:[@"/" stringByAppendingString:name]];
    NSData *data = [NSData dataWithContentsOfFile:path];
    if (!data) return fallback;
    id obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    return obj ? obj : fallback;
}
static void SBSaveJSON(NSString *name, id obj) {
    NSString *path = [SBDataDir() stringByAppendingString:[@"/" stringByAppendingString:name]];
    NSData *data = [NSJSONSerialization dataWithJSONObject:obj options:0 error:nil];
    if (data) [data writeToFile:path atomically:YES];
}
static NSString *SBJSONStr(id obj) {
    NSData *d = [NSJSONSerialization dataWithJSONObject:obj options:0 error:nil];
    if (!d) return @"null";
    return [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding];
}
static UIColor *SBColor(CGFloat r, CGFloat g, CGFloat b) {
    return [UIColor colorWithRed:r / 255.0 green:g / 255.0 blue:b / 255.0 alpha:1];
}
static NSMutableDictionary *gSettings;
static UIColor *SBAccent(void) {
    NSString *name = [gSettings objectForKey:@"accent"];
    if ([name isEqualToString:@"ocean"]) return SBColor(0x1d, 0x6f, 0xb8);
    if ([name isEqualToString:@"forest"]) return SBColor(0x2e, 0x7d, 0x4f);
    if ([name isEqualToString:@"rose"]) return SBColor(0xc2, 0x4a, 0x6d);
    if ([name isEqualToString:@"amber"]) return SBColor(0xb8, 0x6a, 0x1d);
    if ([name isEqualToString:@"violet"]) return SBColor(0x6d, 0x4a, 0xc2);
    if ([name isEqualToString:@"graphite"]) return SBColor(0x4a, 0x55, 0x61);
    return SBColor(0x0b, 0x7f, 0x8c);
}
static UIColor *SBAccentSoft(void) {
    return [UIColor colorWithRed:0x0b / 255.0 green:0x7f / 255.0 blue:0x8c / 255.0 alpha:0.14];
}
static UIButton *SBButton(NSString *title, id target, SEL action) {
    UIButton *b = [UIButton buttonWithType:UIButtonTypeSystem];
    [b setTitle:title forState:UIControlStateNormal];
    [b setTitleColor:[UIColor labelColor] forState:UIControlStateNormal];
    [[b titleLabel] setFont:[UIFont systemFontOfSize:15]];
    [[b layer] setCornerRadius:10];
    [b addTarget:target action:action forControlEvents:UIControlEventTouchUpInside];
    return b;
}
static UIButton *SBPrimaryButton(NSString *title, id target, SEL action) {
    UIButton *b = SBButton(title, target, action);
    b.backgroundColor = SBAccent();
    [b setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
    [[b titleLabel] setFont:[UIFont boldSystemFontOfSize:15]];
    [[b layer] setCornerRadius:12];
    return b;
}
static UILabel *SBLabel(NSString *text, CGFloat size, BOOL bold) {
    UILabel *l = [[UILabel alloc] initWithFrame:CGRectMake(0, 0, 100, 20)];
    l.text = text;
    l.font = bold ? [UIFont boldSystemFontOfSize:size] : [UIFont systemFontOfSize:size];
    l.textColor = [UIColor labelColor];
    l.numberOfLines = 0;
    return l;
}
static UITextField *SBField(NSString *placeholder, BOOL secure) {
    UITextField *f = [[UITextField alloc] initWithFrame:CGRectMake(0, 0, 200, 38)];
    f.placeholder = placeholder;
    f.borderStyle = 0; // none,自訂圓角邊框
    f.backgroundColor = [UIColor secondarySystemBackgroundColor];
    [[f layer] setCornerRadius:12];
    [[f layer] setBorderWidth:1];
    [[f layer] setBorderColor:[SBAccentSoft() CGColor]];
    f.font = [UIFont systemFontOfSize:15];
    f.secureTextEntry = secure;
    f.autocapitalizationType = UITextAutocapitalizationTypeNone;
    f.autocorrectionType = UITextAutocorrectionTypeNo;
    return f;
}


static NSString *SBNewTabHTML(void) {
    return @"<!DOCTYPE html><html><head><meta charset='utf-8'>"
    "<meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<style>"
    "*{box-sizing:border-box}body{margin:0;font-family:-apple-system,'PingFang TC',sans-serif;color:#fff;"
    "min-height:100vh;background:"
    "radial-gradient(ellipse 52% 58% at 18% 30%,#6c5a46 0%,rgba(108,90,70,0) 72%),"
    "radial-gradient(ellipse 48% 62% at 90% 66%,#3f4c76 0%,rgba(63,76,118,0) 72%),"
    "radial-gradient(ellipse 45% 30% at 78% 100%,#55506f 0%,rgba(85,80,111,0) 75%),"
    "linear-gradient(180deg,#3d2a3c 0%,#3e3350 55%,#38203a 100%);"
    "display:flex;flex-direction:column;align-items:center;padding:64px 22px 40px}"
    ".clock{font-size:54px;font-weight:200;letter-spacing:2px;text-shadow:0 1px 12px rgba(0,0,0,.5)}"
    ".date{opacity:.85;margin:2px 0 26px;font-size:15px}"
    "h1{font-size:34px;margin:0;font-weight:700;text-shadow:0 1px 10px rgba(0,0,0,.5)}"
    ".sub{opacity:.85;margin:6px 0 30px}"
    ".glass{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.25);"
    "border-radius:18px;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}"
    "form{width:100%;max-width:520px;display:flex;padding:6px}"
    "input{flex:1;border:0;background:transparent;color:#fff;font-size:17px;padding:10px 12px;outline:none}"
    "input::placeholder{color:rgba(255,255,255,.65)}"
    "button{border:0;background:#0b7f8c;color:#fff;font-size:16px;padding:10px 20px;border-radius:13px}"
    ".links{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:34px;max-width:520px}"
    ".links a{color:#fff;text-decoration:none;padding:14px 18px;font-size:15px}"
    "</style></head><body>"
    "<div class='clock' id='clock'>--:--</div><div class='date' id='date'></div>"
    "<h1>Hi Solov</h1><div class='sub'>我的起始頁</div>"
    "<form class='glass' onsubmit='location.href=\"solovsearch://\"+encodeURIComponent(document.getElementById(\"q\").value);return false'>"
    "<input id='q' placeholder='搜尋或輸入網址' autocomplete='off'><button>搜尋</button></form>"
    "<div class='links'>"
    "<a class='glass' href='https://www.google.com'>Google</a>"
    "<a class='glass' href='https://www.youtube.com'>YouTube</a>"
    "<a class='glass' href='https://github.com'>GitHub</a>"
    "<a class='glass' href='https://zh.wikipedia.org'>維基百科</a>"
    "<a class='glass' href='https://www.bing.com'>Bing</a>"
    "</div>"
    "<script>function tick(){var d=new Date();"
    "document.getElementById('clock').textContent="
    "String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');"
    "document.getElementById('date').textContent=d.toLocaleDateString('zh-TW',"
    "{month:'long',day:'numeric',weekday:'long'})}tick();setInterval(tick,10000)</script>"
    "</body></html>";
}

// 全域狀態
static NSMutableArray *gTabs;          // SBTab
static NSMutableArray *gClosed;        // 已關閉分頁網址
static NSInteger gActive = 0;
static NSMutableArray *gBookmarks;     // {title,url}
static NSMutableArray *gHistory;       // {title,url,at}
static NSMutableArray *gScripts;       // {name,code,match,enabled}
static NSMutableDictionary *gAI;       // base, key, model, proto, autoRun
static NSMutableArray *gConsole;       // strings
static NSMutableArray *gDownloads;     // {name,state,path}

@interface SBTab : NSObject {
    UIWebView *_web;
    NSString *_title;
    BOOL _hidden;
    BOOL _isStartPage;
    NSInteger _autoRefresh;
    double _lastRefresh;
    UIView *_head;
}
@property (nonatomic, strong) UIWebView *web;
@property (nonatomic, copy) NSString *title;
@property (nonatomic) BOOL hidden;
@property (nonatomic) BOOL isStartPage;
@property (nonatomic) NSInteger autoRefresh;
@property (nonatomic) double lastRefresh;
@property (nonatomic, strong) UIView *head;
@end
@implementation SBTab
@synthesize web = _web, title = _title, hidden = _hidden, isStartPage = _isStartPage,
    autoRefresh = _autoRefresh, lastRefresh = _lastRefresh, head = _head;
@end


// UIWebView 同步 JS 評估 + Promise 輪詢,介面比照 WKWebView 的非同步版
@interface SBEvalJob : NSObject {
    UIWebView *_web;
    void (^_handler)(id, NSError *);
    NSInteger _tries;
}
@property (nonatomic, strong) UIWebView *web;
@property (nonatomic, copy) void (^handler)(id, NSError *);
@property (nonatomic) NSInteger tries;
- (void)poll;
@end
@implementation SBEvalJob
@synthesize web = _web, handler = _handler, tries = _tries;
- (void)poll {
    NSString *raw = [_web stringByEvaluatingJavaScriptFromString:
        @"window.__sbRes===undefined||window.__sbRes===null?'':window.__sbRes"];
    if (raw && [raw length] > 0) {
        id obj = [NSJSONSerialization JSONObjectWithData:
            [raw dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
        if ([obj isKindOfClass:[NSDictionary class]] && [obj objectForKey:@"__sbError"]) {
            NSMutableDictionary *info = [NSMutableDictionary dictionary];
            [info setObject:[obj objectForKey:@"__sbError"] forKey:@"NSLocalizedDescription"];
            _handler(nil, [[NSError alloc] initWithDomain:@"SolovJS" code:1 userInfo:info]);
        } else {
            _handler(obj, nil);
        }
        return;
    }
    _tries++;
    if (_tries > 100) {
        NSMutableDictionary *info = [NSMutableDictionary dictionary];
        [info setObject:@"JS 執行逾時" forKey:@"NSLocalizedDescription"];
        _handler(nil, [[NSError alloc] initWithDomain:@"SolovJS" code:2 userInfo:info]);
        return;
    }
    [self performSelector:@selector(poll) withObject:nil afterDelay:0.1];
}
@end
@interface UIWebView (SBEval)
- (void)evaluateJavaScript:(NSString *)js completionHandler:(void (^)(id, NSError *))handler;
@end
@implementation UIWebView (SBEval)
- (void)evaluateJavaScript:(NSString *)js completionHandler:(void (^)(id, NSError *))handler {
    if (!handler) {
        [self stringByEvaluatingJavaScriptFromString:js];
        return;
    }
    NSString *wrapped = [NSString stringWithFormat:
        @"(function(){window.__sbRes=null;try{var v=(%@);"
        "if(v&&typeof v.then==='function'){v.then(function(x){window.__sbRes=JSON.stringify(x===undefined?null:x)},"
        "function(e){window.__sbRes=JSON.stringify({__sbError:String(e)})})}"
        "else{window.__sbRes=JSON.stringify(v===undefined?null:v)}}"
        "catch(e){window.__sbRes=JSON.stringify({__sbError:String(e)})}})()", js];
    [self stringByEvaluatingJavaScriptFromString:wrapped];
    SBEvalJob *job = [[SBEvalJob alloc] init];
    job.web = self;
    job.handler = handler;
    [job poll];
}
@end

static SBTab *SBActiveTab(void) {
    if (!gTabs || [gTabs count] == 0) return nil;
    if (gActive < 0) gActive = 0;
    if (gActive >= (NSInteger)[gTabs count]) gActive = [gTabs count] - 1;
    return [gTabs objectAtIndex:gActive];
}
static NSString *SBSearchTemplate(void) {
    NSString *e = [gSettings objectForKey:@"engine"];
    if ([e isEqualToString:@"bing"]) return @"https://www.bing.com/search?q=%s";
    if ([e isEqualToString:@"duckduckgo"]) return @"https://duckduckgo.com/?q=%s";
    if ([e isEqualToString:@"yahoo"]) return @"https://search.yahoo.com/search?p=%s";
    return @"https://www.google.com/search?q=%s";
}
static NSString *SBNormalizeInput(NSString *raw) {
    NSString *s = SBTrim(raw);
    if ([s length] == 0) return nil;
    NSString *low = [s lowercaseString];
    if ([s hasPrefix:@"@"]) {
        NSArray *parts = [s componentsSeparatedByString:@" "];
        if ([parts count] > 1) {
            NSString *kw = [[parts objectAtIndex:0] substringFromIndex:1];
            NSString *rest = [s substringFromIndex:[[parts objectAtIndex:0] length] + 1];
            NSDictionary *engines = [NSDictionary dictionaryWithObjectsAndKeys:
                @"https://www.youtube.com/results?search_query=%s", @"yt",
                @"https://www.google.com/search?q=%s", @"g",
                @"https://www.bing.com/search?q=%s", @"b",
                @"https://duckduckgo.com/?q=%s", @"ddg",
                @"https://zh.wikipedia.org/wiki/Special:Search?search=%s", @"wiki",
                @"https://github.com/search?q=%s", @"gh",
                @"https://search.yahoo.com/search?p=%s", @"y", nil];
            NSString *tpl = [engines objectForKey:[kw lowercaseString]];
            if (tpl) {
                NSString *q = [rest stringByAddingPercentEncodingWithAllowedCharacters:
                    [NSCharacterSet URLQueryAllowedCharacterSet]];
                return [tpl stringByReplacingOccurrencesOfString:@"%s" withString:q];
            }
        }
    }
    if ([low hasPrefix:@"http://"] || [low hasPrefix:@"https://"] ||
        [low hasPrefix:@"about:"] || [low hasPrefix:@"data:"]) return s;
    BOOL hasSpace = [s rangeOfString:@" "].location != NSNotFound;
    if (!hasSpace && [s rangeOfString:@"."].location != NSNotFound) {
        // 網域樣式; .onion 在 iOS 版不支援(無 Tor),仍照網址載入會失敗並提示
        return [@"https://" stringByAppendingString:s];
    }
    NSString *q = [s stringByAddingPercentEncodingWithAllowedCharacters:
        [NSCharacterSet URLQueryAllowedCharacterSet]];
    return [SBSearchTemplate() stringByReplacingOccurrencesOfString:@"%s" withString:q];
}
static BOOL SBIsOnion(NSString *url) {
    NSURL *u = [NSURL URLWithString:url ?: @""];
    NSString *h = [[u host] lowercaseString];
    return h && [h hasSuffix:@".onion"];
}

// 腳本網址限定:逗號/空白分隔;網域、*.網域、含 * 樣式、!排除
static BOOL SBMatchOne(NSString *rule, NSString *url, NSString *host) {
    if ([rule rangeOfString:@"*"].location != NSNotFound) {
        // 簡單萬用字元比對:切成片段依序找
        NSArray *parts = [rule componentsSeparatedByString:@"*"];
        NSUInteger pos = 0;
        for (NSString *p in parts) {
            if ([p length] == 0) continue;
            NSRange r = [url rangeOfString:p];
            // 用 substring 檢查順序(簡化:只檢查存在與大致順序)
            if (r.location == NSNotFound || r.location < pos) return NO;
            pos = r.location + r.length;
        }
        return YES;
    }
    NSString *r = [rule lowercaseString];
    return [host isEqualToString:r] || [host hasSuffix:[@"." stringByAppendingString:r]];
}
static BOOL SBScriptMatches(NSString *match, NSString *url) {
    NSString *m = SBTrim(match);
    if ([m length] == 0) return YES;
    NSURL *u = [NSURL URLWithString:url ?: @""];
    NSString *host = [[u host] lowercaseString] ?: @"";
    NSArray *rules = [m componentsSeparatedByString:@","];
    BOOL hasInclude = NO, included = NO;
    for (NSString *raw in rules) {
        NSString *rule = SBTrim(raw);
        if ([rule length] == 0) continue;
        // 空白分隔也支援
        for (NSString *sub in [rule componentsSeparatedByString:@" "]) {
            NSString *r = SBTrim(sub);
            if ([r length] == 0) continue;
            if ([r hasPrefix:@"!"]) {
                if (SBMatchOne([r substringFromIndex:1], url, host)) return NO;
            } else {
                hasInclude = YES;
                if (SBMatchOne(r, url, host)) included = YES;
            }
        }
    }
    return hasInclude ? included : YES;
}

// ---------------------------------------------------------------- 前向宣告
@class SBBrowserVC;
static SBBrowserVC *gBrowser;

@interface SBListVC : UIViewController {
    UIScrollView *_scroll;
    NSMutableArray *_rows; // {title, sub, action index}
    id _target;
    SEL _action;
}
- (void)setRows:(NSArray *)rows target:(id)target action:(SEL)action;
- (void)rebuild;
@end

// ---------------------------------------------------------------- 瀏覽器主畫面
@interface SBBrowserVC : UIViewController <UIWebViewDelegate, UITextFieldDelegate> {
    UIView *_topBar;
    UIButton *_backBtn, *_fwdBtn, *_reloadBtn, *_starBtn;
    UITextField *_addr;
    UIView *_webBox;
    UIView *_bottomBar;
    UIScrollView *_tabStrip;
    UIView *_findBar;
    UITextField *_findField;
    UIActivityIndicatorView *_spin;
    BOOL _split;
    BOOL _findOpen;
}
- (void)openURL:(NSString *)url inNewTab:(BOOL)newTab;
- (void)closeTabAt:(NSInteger)idx;
- (void)refreshChrome;
- (void)layoutWeb;
- (void)note:(NSString *)msg;
@end

// 面板們
@interface SBTabsVC : SBListVC @end
@interface SBLibraryVC : SBListVC { BOOL _history; } - (void)setHistory:(BOOL)h; @end
@interface SBScriptsVC : SBListVC @end
@interface SBScriptEditVC : UIViewController {
    NSInteger _index; // -1 新增
    UITextField *_nameF, *_matchF;
    UITextView *_codeV;
    UISwitch *_enabledS;
}
- (void)setIndex:(NSInteger)i;
@end
@interface SBAIVC : UIViewController {
    UITextView *_log;
    UITextField *_taskF;
    UISwitch *_autoS;
    BOOL _running;
    NSInteger _step;
    NSMutableArray *_hist;
    NSString *_task;
}
@end
@interface SBDevVC : UIViewController {
    UITextView *_out;
    UITextField *_evalF;
}
@end
@interface SBSettingsVC : UIViewController {
    UISegmentedControl *_engineSeg;
    UISegmentedControl *_layoutSeg;
    UISegmentedControl *_accentSeg;
    UISwitch *_blockS;
    UISwitch *_restoreS;
    UITextField *_uaF, *_homeF;
    UITextField *_aiBaseF, *_aiKeyF, *_aiModelF;
    UISegmentedControl *_aiProtoSeg;
}
@end
@interface SBDownloadsVC : SBListVC @end

// ---------------------------------------------------------------- SBListVC
@implementation SBListVC
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    // 面板頁顯示導覽列(返回鈕/標題/右上按鈕);只有根瀏覽器頁隱藏
    [self.navigationController setNavigationBarHidden:NO animated:animated];
}
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor systemBackgroundColor];
    _scroll = [[UIScrollView alloc] initWithFrame:self.view.bounds];
    _scroll.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [self.view addSubview:_scroll];
}
- (void)setRows:(NSArray *)rows target:(id)target action:(SEL)action {
    _rows = [NSMutableArray arrayWithArray:rows];
    _target = target;
    _action = action;
    [self rebuild];
}
- (void)rebuild {
    if (!_scroll) return;
    for (UIView *v in [_scroll subviews]) [v removeFromSuperview];
    CGFloat w = _scroll ? _scroll.bounds.size.width : self.view.bounds.size.width;
    CGFloat y = 8;
    NSInteger i = 0;
    for (NSDictionary *row in _rows) {
        UIButton *b = [UIButton buttonWithType:UIButtonTypeSystem];
        b.frame = CGRectMake(14, y, w - 28, 56);
        b.backgroundColor = [UIColor secondarySystemBackgroundColor];
        [[b layer] setCornerRadius:14];
        [[b layer] setBorderWidth:1];
        [[b layer] setBorderColor:[SBAccentSoft() CGColor]];
        NSString *t = [row objectForKey:@"title"] ?: @"";
        NSString *sub = [row objectForKey:@"sub"];
        [b setTitle:sub ? [NSString stringWithFormat:@"%@\n%@", t, sub] : t
            forState:UIControlStateNormal];
        [b setTitleColor:[UIColor labelColor] forState:UIControlStateNormal];
        [[b titleLabel] setFont:[UIFont systemFontOfSize:15]];
        [b titleLabel].numberOfLines = 2; // 標題+副標題(URL/狀態/限定)都要顯示
        [b titleLabel].lineBreakMode = 4; // NSLineBreakByTruncatingTail
        b.contentHorizontalAlignment = 1; // UIControlContentHorizontalAlignmentLeft
        b.titleEdgeInsets = UIEdgeInsetsMake(0, 14, 0, 14);
        b.tag = i;
        [b addTarget:self action:@selector(rowTapped:) forControlEvents:UIControlEventTouchUpInside];
        [_scroll addSubview:b];
        y += 66;
        i++;
    }
    if ([_rows count] == 0) {
        UILabel *l = SBLabel(@"（目前沒有項目）", 15, NO);
        l.frame = CGRectMake(16, 20, w - 32, 24);
        l.textColor = [UIColor secondaryLabelColor];
        [_scroll addSubview:l];
        y = 60;
    }
    _scroll.contentSize = CGSizeMake(w, y + 16);
}
- (void)rowTapped:(UIButton *)b {
    if (_target && _action) {
        // performSelector with NSNumber
        [_target performSelector:_action withObject:[NSNumber numberWithInteger:b.tag]];
    }
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    // 內容避開狀態列+導覽列(safeArea),不再壓在導覽列底下或留死空間
    UIEdgeInsets ins = self.view.safeAreaInsets;
    CGRect b = self.view.bounds;
    _scroll.frame = CGRectMake(ins.left, ins.top,
        b.size.width - ins.left - ins.right, b.size.height - ins.top - ins.bottom);
    [self rebuild];
}
@end

// ---------------------------------------------------------------- 主畫面實作
@implementation SBBrowserVC
- (UIWebView *)makeWebView {
    UIWebView *wv = [[UIWebView alloc] initWithFrame:CGRectMake(0, 0, 100, 100)];
    wv.backgroundColor = [UIColor whiteColor];
    wv.opaque = YES;
    wv.delegate = self;
    wv.scalesPageToFit = YES;
    // 點方塊(網頁區)設為使用中分頁;不取消觸控,連結/捲動照常
    UITapGestureRecognizer *tap = [[UITapGestureRecognizer alloc]
        initWithTarget:self action:@selector(webTap:)];
    tap.cancelsTouchesInView = NO;
    [wv addGestureRecognizer:tap];
    NSString *ua = SBTrim([gSettings objectForKey:@"ua"]);
    NSMutableDictionary *defs = [NSMutableDictionary dictionary];
    [defs setObject:[ua length] ? ua :
        @"Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1"
        forKey:@"UserAgent"];
    [[NSUserDefaults standardUserDefaults] registerDefaults:defs];
    return wv;
}
- (SBTab *)newTabWithURL:(NSString *)url {
    SBTab *tab = [[SBTab alloc] init];
    tab.web = [self makeWebView];
    tab.title = @"新分頁";
    [gTabs addObject:tab];
    gActive = [gTabs count] - 1;
    [self layoutWeb];
    if (url) [self loadURL:url tab:tab];
    else {
        NSString *home = SBTrim([gSettings objectForKey:@"homepage"]);
        [self loadURL:[home length] ? SBNormalizeInput(home) : @"solov://newtab" tab:tab];
    }
    return tab;
}
- (void)loadURL:(NSString *)url tab:(SBTab *)tab {
    if (!url) return;
    if ([url isEqualToString:@"solov://newtab"]) {
        tab.isStartPage = YES;
        tab.title = @"新分頁";
        [tab.web loadHTMLString:SBNewTabHTML() baseURL:nil];
        [self refreshChrome];
        return;
    }
    if (SBIsOnion(url)) {
        [self note:@"iOS 版不支援 .onion（iOS 16 的 WKWebView 沒有代理 API，無法接 Tor）。請用桌面 exe 版開啟。"];
        return;
    }
    NSURL *u = [NSURL URLWithString:url];
    if (u) {
        tab.isStartPage = NO;
        [tab.web loadRequest:[NSMutableURLRequest requestWithURL:u]];
    }
}
- (void)openURL:(NSString *)url inNewTab:(BOOL)newTab {
    if (newTab || !SBActiveTab()) {
        [self newTabWithURL:url];
    } else {
        [self loadURL:url tab:SBActiveTab()];
    }
    [self refreshChrome];
}
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor systemBackgroundColor];
    self.title = @"索洛夫瀏覽器";
    gBrowser = self;

    _tabStrip = [[UIScrollView alloc] initWithFrame:CGRectMake(0, 0, 320, 38)];
    _tabStrip.backgroundColor = [UIColor tertiarySystemBackgroundColor];
    _tabStrip.showsHorizontalScrollIndicator = NO;
    [self.view addSubview:_tabStrip];
    _topBar = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 100, 52)];
    _topBar.backgroundColor = [UIColor secondarySystemBackgroundColor];
    [self.view addSubview:_topBar];
    _backBtn = SBButton(@"‹", self, @selector(goBack));
    _fwdBtn = SBButton(@"›", self, @selector(goFwd));
    _reloadBtn = SBButton(@"↻", self, @selector(reloadPage));
    _starBtn = SBButton(@"☆", self, @selector(toggleBookmark));
    _addr = SBField(@"搜尋或輸入網址", NO);
    _addr.keyboardType = UIKeyboardTypeURL;
    _addr.returnKeyType = UIReturnKeyGo;
    _addr.delegate = self;
    _spin = [[UIActivityIndicatorView alloc] initWithFrame:CGRectMake(0, 0, 20, 20)];
    _spin.hidesWhenStopped = YES;
    for (UIView *v in [NSArray arrayWithObjects:_backBtn, _fwdBtn, _reloadBtn, _addr, _starBtn, _spin, nil])
        [_topBar addSubview:v];

    _webBox = [[UIView alloc] initWithFrame:CGRectMake(0, 52, 100, 100)];
    [self.view addSubview:_webBox];

    _findBar = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 100, 44)];
    _findBar.backgroundColor = [UIColor secondarySystemBackgroundColor];
    _findBar.hidden = YES;
    _findField = SBField(@"在頁面中尋找", NO);
    _findField.delegate = self;
    _findField.returnKeyType = UIReturnKeySearch;
    UIButton *findNext = SBButton(@"下一個", self, @selector(findNext));
    UIButton *findPrev = SBButton(@"上一個", self, @selector(findPrev));
    UIButton *findClose = SBButton(@"✕", self, @selector(toggleFind));
    for (UIView *v in [NSArray arrayWithObjects:_findField, findPrev, findNext, findClose, nil])
        [_findBar addSubview:v];
    findPrev.tag = 1; findNext.tag = 2; findClose.tag = 3;
    [self.view addSubview:_findBar];

    _bottomBar = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 100, 42)];
    _bottomBar.backgroundColor = [UIColor secondarySystemBackgroundColor];
    [self.view addSubview:_bottomBar];
    NSArray *items = [NSArray arrayWithObjects:
        [NSArray arrayWithObjects:@"⌂ 首頁", @"goHome", nil],
        [NSArray arrayWithObjects:@"▦ 分頁", @"showTabs", nil],
        [NSArray arrayWithObjects:@"▥ 配置", @"cycleLayout", nil],
        [NSArray arrayWithObjects:@"🧩 腳本", @"showScripts", nil],
        [NSArray arrayWithObjects:@"★ 書籤", @"showBookmarks", nil],
        [NSArray arrayWithObjects:@"◷ 歷史", @"showHistory", nil],
        [NSArray arrayWithObjects:@"✦ AI", @"showAI", nil],
        [NSArray arrayWithObjects:@"</> 開發", @"showDev", nil],
        [NSArray arrayWithObjects:@"⬇ 下載", @"showDownloads", nil],
        [NSArray arrayWithObjects:@"⌕ 尋找", @"toggleFind", nil],
        [NSArray arrayWithObjects:@"⚙ 設定", @"showSettings", nil], nil];
    NSInteger i = 0;
    for (NSArray *it in items) {
        UIButton *b = SBButton([it objectAtIndex:0], self,
            NSSelectorFromString([it objectAtIndex:1]));
        b.tag = 100 + i;
        [b titleLabel].numberOfLines = 2;
        [b titleLabel].textAlignment = NSTextAlignmentCenter;
        [b setTitleColor:SBAccent() forState:UIControlStateNormal];
        [[b titleLabel] setFont:[UIFont systemFontOfSize:12]];
        [_bottomBar addSubview:b];
        i++;
    }

    if ([gTabs count] == 0) {
        NSArray *saved = SBLoadJSON(@"session.json", nil);
        if ([saved isKindOfClass:[NSArray class]] && [saved count] > 0 &&
            ![[gSettings objectForKey:@"noRestore"] boolValue]) {
            for (NSString *u in saved) [self newTabWithURL:u];
            gActive = 0;
        } else {
            [self newTabWithURL:nil];
        }
    }
    [NSTimer scheduledTimerWithTimeInterval:5 target:self
        selector:@selector(autoRefreshTick) userInfo:nil repeats:YES];
    [self layoutWeb];
    [self refreshChrome];
}
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    // 只有根瀏覽器頁隱藏導覽列;推入的面板頁在各自 viewWillAppear 顯示
    [self.navigationController setNavigationBarHidden:YES animated:animated];
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGRect b = self.view.bounds;
    // 真實 safeArea:8 Plus 狀態列 20、瀏海機 47、橫向 0,不再寫死 47
    CGFloat top = self.view.safeAreaInsets.top;
    _tabStrip.frame = CGRectMake(0, top, b.size.width, 38);
    [self refreshTabStrip];
    _topBar.frame = CGRectMake(0, top + 38, b.size.width, 52);
    CGFloat bw = 36;
    _backBtn.frame = CGRectMake(2, 6, bw, 40);
    _fwdBtn.frame = CGRectMake(2 + bw, 6, bw, 40);
    _reloadBtn.frame = CGRectMake(2 + bw * 2, 6, bw, 40);
    _starBtn.frame = CGRectMake(b.size.width - 42, 6, 40, 40);
    _spin.frame = CGRectMake(b.size.width - 66, 16, 20, 20);
    _addr.frame = CGRectMake(2 + bw * 3 + 2, 8, b.size.width - (2 + bw * 3 + 2) - 70, 36);

    CGFloat findH = _findOpen ? 44 : 0;
    _bottomBar.frame = CGRectMake(0, top + 90, b.size.width, 42);
    NSInteger n = 0;
    for (UIView *v in [_bottomBar subviews]) if (v.tag >= 100) n++;
    if (n < 1) n = 1;
    CGFloat iw = b.size.width / n;
    for (UIView *v in [_bottomBar subviews]) {
        if (v.tag >= 100) v.frame = CGRectMake((v.tag - 100) * iw, 2, iw, 38);
    }
    _findBar.frame = CGRectMake(0, top + 132, b.size.width, findH);
    if (_findOpen) {
        _findField.frame = CGRectMake(8, 5, b.size.width - 190, 34);
        for (UIView *v in [_findBar subviews]) {
            if (v.tag == 1) v.frame = CGRectMake(b.size.width - 182, 5, 56, 34);
            if (v.tag == 2) v.frame = CGRectMake(b.size.width - 124, 5, 56, 34);
            if (v.tag == 3) v.frame = CGRectMake(b.size.width - 64, 5, 56, 34);
        }
    }
    _webBox.frame = CGRectMake(0, top + 132 + findH, b.size.width,
        b.size.height - (top + 132 + findH) - self.view.safeAreaInsets.bottom);
    _webBox.backgroundColor = [UIColor tertiarySystemBackgroundColor];
    [self layoutWeb];
}
- (NSString *)layoutMode {
    NSString *mode = [gSettings objectForKey:@"layoutMode"];
    return mode ? mode : @"grid";
}
- (void)cycleLayout {
    NSArray *modes = [NSArray arrayWithObjects:@"single", @"grid", @"row", @"column", nil];
    NSArray *names = [NSArray arrayWithObjects:@"單一分頁", @"自動網格", @"左右並排", @"上下堆疊", nil];
    NSInteger idx = [modes indexOfObject:[self layoutMode]];
    if (idx == NSNotFound) idx = 1;
    idx = (idx + 1) % [modes count];
    [gSettings setObject:[modes objectAtIndex:idx] forKey:@"layoutMode"];
    SBSaveJSON(@"settings.json", gSettings);
    [self layoutWeb];
    [self note:[@"畫面配置：" stringByAppendingString:[names objectAtIndex:idx]]];
}
- (UIView *)headForTab:(SBTab *)t index:(NSInteger)idx {
    if (!t.head) {
        UIView *head = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 100, 26)];
        UILabel *l = SBLabel(@"", 12, NO);
        l.tag = 1;
        [head addSubview:l];
        UIButton *eye = SBButton(@"👁", self, @selector(headEye:));
        eye.tag = 2;
        [head addSubview:eye];
        UIButton *max = SBButton(@"⛶", self, @selector(headMax:));
        max.tag = 3;
        [head addSubview:max];
        UIButton *close = SBButton(@"✕", self, @selector(headClose:));
        close.tag = 4;
        [head addSubview:close];
        // 點標題列設為使用中分頁(按鈕觸控不取消,眼睛/放大/關閉照常)
        UITapGestureRecognizer *tap = [[UITapGestureRecognizer alloc]
            initWithTarget:self action:@selector(headTap:)];
        tap.cancelsTouchesInView = NO;
        [head addGestureRecognizer:tap];
        t.head = head;
    }
    t.head.tag = 300 + idx;
    for (UIView *v in [t.head subviews]) v.tag = (v.tag % 10) + (idx + 1) * 10;
    BOOL active = (idx == gActive);
    t.head.backgroundColor = active ? SBAccent() : [UIColor secondarySystemBackgroundColor];
    for (UIView *v in [t.head subviews]) {
        if ([v isKindOfClass:[UILabel class]]) {
            UILabel *l = (UILabel *)v;
            l.text = [t.title length] ? t.title : @"新分頁";
            l.textColor = active ? [UIColor whiteColor] : [UIColor labelColor];
        } else if ([v isKindOfClass:[UIButton class]]) {
            [(UIButton *)v setTitleColor:active ? [UIColor whiteColor] : [UIColor labelColor]
                forState:UIControlStateNormal];
        }
    }
    return t.head;
}
- (NSInteger)tabIndexFromHeadButton:(UIButton *)b {
    return (b.tag / 10) - 1;
}
- (void)activateTabAt:(NSInteger)idx {
    if (idx < 0 || idx >= [gTabs count] || idx == gActive) return;
    gActive = idx;
    [self layoutWeb];
    [self refreshChrome];
}
- (void)headTap:(UITapGestureRecognizer *)gr {
    [self activateTabAt:gr.view.tag - 300];
}
- (void)webTap:(UITapGestureRecognizer *)gr {
    for (NSInteger i = 0; i < [gTabs count]; i++)
        if ([[gTabs objectAtIndex:i] web] == gr.view) { [self activateTabAt:i]; return; }
}
- (void)headEye:(UIButton *)b {
    NSInteger idx = [self tabIndexFromHeadButton:b];
    if (idx < 0 || idx >= [gTabs count]) return;
    SBTab *t = [gTabs objectAtIndex:idx];
    NSInteger visible = 0;
    for (SBTab *x in gTabs) if (!x.hidden) visible++;
    if (!t.hidden && visible <= 1) { [self note:@"至少保留一個分頁在畫面上"]; return; }
    t.hidden = !t.hidden;
    if (t.hidden && idx == gActive) {
        // 使用中分頁被收起:改選第一個還在畫面上的分頁
        for (NSInteger i = 0; i < [gTabs count]; i++)
            if (![[gTabs objectAtIndex:i] hidden]) { gActive = i; break; }
    }
    [self layoutWeb];
    [self refreshChrome];
}
- (void)headMax:(UIButton *)b {
    NSInteger idx = [self tabIndexFromHeadButton:b];
    if (idx < 0 || idx >= [gTabs count]) return;
    gActive = idx;
    NSString *mode = [self layoutMode];
    [gSettings setObject:[mode isEqualToString:@"single"] ? @"grid" : @"single"
        forKey:@"layoutMode"];
    SBSaveJSON(@"settings.json", gSettings);
    [self layoutWeb];
    [self refreshChrome];
}
- (void)headClose:(UIButton *)b {
    NSInteger idx = [self tabIndexFromHeadButton:b];
    [self closeTabAt:idx];
}
- (void)closeTabAt:(NSInteger)idx {
    if (idx < 0 || idx >= [gTabs count]) return;
    SBTab *t = [gTabs objectAtIndex:idx];
    NSString *url = [[[t.web request] URL] absoluteString];
    if (url && [url hasPrefix:@"http"]) [gClosed insertObject:url atIndex:0];
    [t.web removeFromSuperview];
    [t.head removeFromSuperview];
    [gTabs removeObjectAtIndex:idx];
    if ([gTabs count] == 0) { [self newTabWithURL:nil]; return; }
    if (idx < gActive) gActive--;
    if (gActive >= [gTabs count]) gActive = [gTabs count] - 1;
    if (gActive < 0) gActive = 0;
    if ([[gTabs objectAtIndex:gActive] hidden]) {
        // 關閉後使用中分頁落在已收起的分頁:改選第一個還在畫面上的;
        // 全部都收起時把使用中分頁放回畫面,旗標與顯示一致
        BOOL found = NO;
        for (NSInteger i = 0; i < [gTabs count]; i++)
            if (![[gTabs objectAtIndex:i] hidden]) { gActive = i; found = YES; break; }
        if (!found) [[gTabs objectAtIndex:gActive] setHidden:NO];
    }
    [self layoutWeb];
    [self refreshChrome];
    [self saveSession];
}
- (void)saveSession {
    NSMutableArray *urls = [NSMutableArray array];
    for (SBTab *t in gTabs) {
        NSString *u = [[[t.web request] URL] absoluteString];
        if (u && [u hasPrefix:@"http"]) [urls addObject:u];
    }
    SBSaveJSON(@"session.json", urls);
}
- (void)autoRefreshTick {
    double now = [[NSDate date] timeIntervalSince1970];
    for (SBTab *t in gTabs) {
        if (t.autoRefresh > 0 && !t.hidden && ![t.web loading] &&
            now - t.lastRefresh >= t.autoRefresh) {
            t.lastRefresh = now;
            if (t.isStartPage) [self loadURL:@"solov://newtab" tab:t];
            else [t.web reload];
        }
    }
}
- (void)layoutWeb {
    if (!_webBox) return;
    SBTab *tab = SBActiveTab();
    if (!tab) return;
    CGRect box = _webBox.bounds;
    if (box.size.width < 10 || box.size.height < 10) return;
    NSString *mode = [self layoutMode];
    NSMutableArray *visible = [NSMutableArray array];
    if ([mode isEqualToString:@"single"] || [gTabs count] == 1) {
        [visible addObject:tab];
    } else {
        for (SBTab *t in gTabs) if (!t.hidden) [visible addObject:t];
        if ([visible count] == 0) [visible addObject:tab];
    }
    CGFloat gap = 4;
    // 方塊最小尺寸:太窄/太矮就換行或減少同時顯示數,不產生負寬高
    NSInteger maxCols = (NSInteger)((box.size.width - gap) / (120 + gap));
    NSInteger maxRows = (NSInteger)((box.size.height - gap) / (110 + gap));
    if (maxCols < 1) maxCols = 1;
    if (maxRows < 1) maxRows = 1;
    NSInteger cap = maxCols * maxRows;
    if ((NSInteger)[visible count] > cap) {
        // 超過可顯示數:只排前 cap 個,但使用中分頁一定要在畫面上
        BOOL activeIn = NO;
        for (NSInteger i = 0; i < cap; i++)
            if ([visible objectAtIndex:i] == tab) activeIn = YES;
        while ((NSInteger)[visible count] > cap)
            [visible removeObjectAtIndex:[visible count] - 1];
        if (!activeIn && cap > 0) [visible replaceObjectAtIndex:cap - 1 withObject:tab];
    }
    NSInteger n = [visible count];
    NSInteger cols = 1, rows = 1;
    if ([mode isEqualToString:@"row"]) {
        cols = n < maxCols ? n : maxCols; // 放不下就換行,不擠成負寬
        rows = (n + cols - 1) / cols;
    } else if ([mode isEqualToString:@"column"]) {
        rows = n < maxRows ? n : maxRows;
        cols = (n + rows - 1) / rows;
    } else if (n > 1) {
        cols = (NSInteger)ceil(sqrt((double)n));
        if (box.size.height > box.size.width) {
            if (cols > 2) cols = 2;
            if (n == 2) cols = 1; // 直向兩分頁上下堆疊,不要擠成兩欄
        }
        if (cols > maxCols) cols = maxCols;
        if (cols < 1) cols = 1;
        rows = (n + cols - 1) / cols;
    }
    for (NSInteger i = 0; i < [gTabs count]; i++) {
        SBTab *t = [gTabs objectAtIndex:i];
        BOOL want = [visible containsObject:t];
        if (want) {
            if ([t.web superview] != _webBox) [_webBox addSubview:t.web];
            UIView *head = [self headForTab:t index:i];
            if ([head superview] != _webBox) [_webBox addSubview:head];
        } else {
            if ([t.web superview] == _webBox) [t.web removeFromSuperview];
            if ([t.head superview] == _webBox) [t.head removeFromSuperview];
        }
    }
    CGFloat headH = (n > 1) ? 26 : 0;
    CGFloat tw = (box.size.width - gap * (cols + 1)) / cols;
    CGFloat th = (box.size.height - gap * (rows + 1)) / rows;
    if (tw < 0) tw = 0;
    if (th < 0) th = 0;
    for (NSInteger i = 0; i < n; i++) {
        SBTab *t = [visible objectAtIndex:i];
        CGFloat x = gap + (i % cols) * (tw + gap);
        CGFloat y = gap + (i / cols) * (th + gap);
        if (headH > 0) {
            t.head.frame = CGRectMake(x, y, tw, headH);
            // 窄方塊:先收眼睛/放大、再收標題,關閉鈕保留;座標不為負
            BOOL showEyeMax = tw >= 150;
            BOOL showLabel = tw >= 70;
            for (UIView *v in [t.head subviews]) {
                NSInteger kind = v.tag % 10;
                if (kind == 1) {
                    v.hidden = !showLabel;
                    CGFloat lw = showEyeMax ? tw - 110 : tw - 42;
                    v.frame = CGRectMake(8, 3, lw > 0 ? lw : 0, 20);
                } else if (kind == 2) {
                    v.hidden = !showEyeMax;
                    v.frame = CGRectMake(tw - 102 > 0 ? tw - 102 : 0, 0, 32, 26);
                } else if (kind == 3) {
                    v.hidden = !showEyeMax;
                    v.frame = CGRectMake(tw - 68 > 0 ? tw - 68 : 0, 0, 32, 26);
                } else if (kind == 4) {
                    v.hidden = NO;
                    v.frame = CGRectMake(tw - 34 > 0 ? tw - 34 : 0, 0, 32, 26);
                }
            }
        }
        CGFloat webH = th - headH;
        t.web.frame = CGRectMake(x, y + headH, tw, webH > 0 ? webH : 0);
        [[t.web layer] setCornerRadius:6];
    }
}

- (void)refreshTabStrip {
    for (UIView *v in [_tabStrip subviews]) [v removeFromSuperview];
    CGFloat x = 8;
    for (NSInteger i = 0; i < [gTabs count]; i++) {
        SBTab *t = [gTabs objectAtIndex:i];
        BOOL active = (i == gActive);
        NSString *title = [t.title length] ? t.title : @"新分頁";
        if ([title length] > 12) title = [[title substringToIndex:12] stringByAppendingString:@"…"];
        UIButton *chip = [UIButton buttonWithType:UIButtonTypeSystem];
        [chip setTitle:title forState:UIControlStateNormal];
        chip.contentHorizontalAlignment = 1; // 靠左,右邊留給獨立的關閉鈕
        chip.titleEdgeInsets = UIEdgeInsetsMake(0, 12, 0, 30);
        [[chip titleLabel] setFont:[UIFont systemFontOfSize:13]];
        [chip setTitleColor:active ? [UIColor whiteColor] : [UIColor labelColor]
            forState:UIControlStateNormal];
        chip.backgroundColor = active ? SBAccent()
            : [UIColor tertiarySystemBackgroundColor];
        [[chip layer] setCornerRadius:16];
        CGFloat cw = 44 + [title length] * 13;
        if (cw > 180) cw = 180;
        chip.frame = CGRectMake(x, 4, cw, 30);
        chip.tag = 200 + i;
        [chip addTarget:self action:@selector(tabChipTap:)
            forControlEvents:UIControlEventTouchUpInside];
        [_tabStrip addSubview:chip];
        UIButton *chipClose = [UIButton buttonWithType:UIButtonTypeSystem];
        [chipClose setTitle:@"✕" forState:UIControlStateNormal];
        [[chipClose titleLabel] setFont:[UIFont systemFontOfSize:13]];
        [chipClose setTitleColor:active ? [UIColor whiteColor] : [UIColor labelColor]
            forState:UIControlStateNormal];
        chipClose.frame = CGRectMake(x + cw - 30, 4, 28, 30);
        chipClose.tag = 400 + i;
        [chipClose addTarget:self action:@selector(tabChipClose:)
            forControlEvents:UIControlEventTouchUpInside];
        [_tabStrip addSubview:chipClose];
        x += cw + 8;
    }
    UIButton *plus = [UIButton buttonWithType:UIButtonTypeSystem];
    [plus setTitle:@"＋" forState:UIControlStateNormal];
    [[plus titleLabel] setFont:[UIFont boldSystemFontOfSize:18]];
    [plus setTitleColor:SBAccent() forState:UIControlStateNormal];
    plus.frame = CGRectMake(x, 4, 36, 30);
    [plus addTarget:self action:@selector(newTabTap)
        forControlEvents:UIControlEventTouchUpInside];
    [_tabStrip addSubview:plus];
    _tabStrip.contentSize = CGSizeMake(x + 44, 38);
}
- (void)tabChipTap:(UIButton *)sender {
    NSInteger idx = sender.tag - 200;
    if (idx < 0 || idx >= [gTabs count]) return;
    gActive = idx;
    [[gTabs objectAtIndex:idx] setHidden:NO];
    [self layoutWeb];
    [self refreshChrome];
}
- (void)tabChipClose:(UIButton *)sender {
    // 獨立的 ✕ 按鈕:單一模式也關得掉(關到最後一個會開新起始頁)
    [self closeTabAt:sender.tag - 400];
}
- (void)newTabTap {
    [self newTabWithURL:nil];
    [self layoutWeb];
    [self refreshChrome];
}
- (void)refreshChrome {
    SBTab *tab = SBActiveTab();
    if (!tab) return;
    NSString *url = [[[tab.web request] URL] absoluteString] ?: @"";
    if (![_addr isFirstResponder])
        _addr.text = (tab.isStartPage || [url hasPrefix:@"solov://"] ||
            [url isEqualToString:@"about:blank"]) ? @"" : url;
    [_backBtn setTitleColor:tab.web.canGoBack ? [UIColor labelColor] : [UIColor systemGrayColor]
        forState:UIControlStateNormal];
    [_fwdBtn setTitleColor:tab.web.canGoForward ? [UIColor labelColor] : [UIColor systemGrayColor]
        forState:UIControlStateNormal];
    BOOL marked = NO;
    if (!tab.isStartPage)
        for (NSDictionary *bm in gBookmarks)
            if ([[bm objectForKey:@"url"] isEqualToString:url]) marked = YES;
    [_starBtn setTitle:marked ? @"★" : @"☆" forState:UIControlStateNormal];
    [_starBtn setTitleColor:marked ? SBAccent() : [UIColor labelColor]
        forState:UIControlStateNormal];
    self.title = [tab.title length] ? tab.title : @"索洛夫瀏覽器";
    [self refreshTabStrip];
    [self saveSession];
}
- (void)note:(NSString *)msg { [self note:msg retries:0]; }
- (void)note:(NSString *)msg retries:(NSInteger)retries {
    // 呈現在最上層的面板頁,不要呈現在被蓋住的根頁(會被系統擋下/警告)
    UIViewController *host = self.navigationController ?
        self.navigationController.topViewController : self;
    if (!host) host = self;
    if (host.presentedViewController) {
        // 已有彈窗/選單(可能正在關閉):稍等再試,最多約 2 秒後放棄
        if (retries < 5)
            [self performSelector:@selector(noteRetry:) withObject:
                [NSArray arrayWithObjects:msg, [NSNumber numberWithInteger:retries + 1], nil]
                afterDelay:0.4];
        return;
    }
    UIAlertController *a = [UIAlertController alertControllerWithTitle:nil
        message:msg preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"好" style:UIAlertActionStyleDefault handler:nil]];
    [host presentViewController:a animated:YES completion:nil];
}
- (void)noteRetry:(NSArray *)args {
    [self note:[args objectAtIndex:0]
        retries:[[args objectAtIndex:1] integerValue]];
}
- (void)goBack { [SBActiveTab().web goBack]; }
- (void)goFwd { [SBActiveTab().web goForward]; }
- (void)reloadPage {
    SBTab *tab = SBActiveTab();
    if (!tab) return;
    // 起始頁重新整理要重載起始 HTML,reload about:blank 會變空白頁
    if (tab.isStartPage) [self loadURL:@"solov://newtab" tab:tab];
    else [tab.web reload];
}
- (void)toggleBookmark {
    SBTab *tab = SBActiveTab();
    NSString *url = [[[tab.web request] URL] absoluteString];
    if (!tab || tab.isStartPage || !url ||
        [url isEqualToString:@"about:blank"] || [url hasPrefix:@"solov://"]) {
        [self note:@"起始頁不需要加入書籤"];
        return;
    }
    for (NSInteger i = [gBookmarks count] - 1; i >= 0; i--) {
        if ([[[gBookmarks objectAtIndex:i] objectForKey:@"url"] isEqualToString:url]) {
            [gBookmarks removeObjectAtIndex:i];
            SBSaveJSON(@"bookmarks.json", gBookmarks);
            [self refreshChrome];
            [self note:@"已移除書籤"];
            return;
        }
    }
    NSMutableDictionary *bm = [NSMutableDictionary dictionary];
    [bm setObject:tab.title ?: url forKey:@"title"];
    [bm setObject:url forKey:@"url"];
    [gBookmarks insertObject:bm atIndex:0];
    SBSaveJSON(@"bookmarks.json", gBookmarks);
    [self refreshChrome];
    [self note:@"已加入書籤"];
}
- (BOOL)textFieldShouldReturn:(UITextField *)field {
    [field resignFirstResponder];
    if (field == _addr) {
        NSString *url = SBNormalizeInput(field.text);
        if (url) [self openURL:url inNewTab:NO];
    } else if (field == _findField) {
        [self doFind:NO];
    }
    return YES;
}
- (void)toggleFind {
    _findOpen = !_findOpen;
    _findBar.hidden = !_findOpen;
    [self viewDidLayoutSubviews];
    if (_findOpen) [_findField becomeFirstResponder];
}
- (void)doFind:(BOOL)backwards {
    NSString *q = SBTrim(_findField.text);
    if ([q length] == 0) return;
    NSString *js = [NSString stringWithFormat:@"window.find(%@, false, %@, true)",
        SBJSONStr(q), backwards ? @"true" : @"false"];
    NSString *r = [SBActiveTab().web stringByEvaluatingJavaScriptFromString:js];
    NSString *countJS = [NSString stringWithFormat:
        @"(document.body.innerText.match(new RegExp(%@.replace(/[.*+?^${}()|[\\]\\\\]/g,'\\\\$&'),'gi'))||[]).length",
        SBJSONStr(q)];
    NSString *cnt = [SBActiveTab().web stringByEvaluatingJavaScriptFromString:countJS];
    if (![r isEqualToString:@"true"]) [self note:@"找不到"];
    else [self note:[NSString stringWithFormat:@"共 %@ 處", cnt ?: @"?"]];
}
- (void)findNext { [self doFind:NO]; }
- (void)findPrev { [self doFind:YES]; }
- (void)toggleSplit {
    if ([gTabs count] < 2) { [self note:@"分割需要至少兩個分頁"]; return; }
    _split = !_split;
    [self layoutWeb];
}
- (void)push:(UIViewController *)vc title:(NSString *)title {
    vc.title = title;
    [self.navigationController pushViewController:vc animated:YES];
}
- (void)goHome {
    NSString *home = SBTrim([gSettings objectForKey:@"homepage"]);
    [self openURL:[home length] ? SBNormalizeInput(home) : @"solov://newtab" inNewTab:NO];
}
- (void)showHistory {
    SBLibraryVC *vc = [[SBLibraryVC alloc] init];
    [vc setHistory:YES];
    [self push:vc title:@"歷史紀錄"];
}
- (void)showDownloads { [self push:[[SBDownloadsVC alloc] init] title:@"下載管理"]; }
- (void)showTabs { [self push:[[SBTabsVC alloc] init] title:@"分頁"]; }
- (void)showBookmarks {
    SBLibraryVC *vc = [[SBLibraryVC alloc] init];
    [vc setHistory:NO];
    [self push:vc title:@"書籤"];
}
- (void)showScripts { [self push:[[SBScriptsVC alloc] init] title:@"擴充套件（使用者腳本）"]; }
- (void)showAI { [self push:[[SBAIVC alloc] init] title:@"AI 助手"]; }
- (void)showDev { [self push:[[SBDevVC alloc] init] title:@"開發者工具"]; }
- (void)showSettings { [self push:[[SBSettingsVC alloc] init] title:@"設定"]; }

// UIWebViewDelegate
- (BOOL)webView:(UIWebView *)wv shouldStartLoadWithRequest:(NSURLRequest *)req
    navigationType:(NSInteger)type {
    NSString *url = [[req URL] absoluteString] ?: @"";
    if ([url hasPrefix:@"solovsearch://"]) {
        NSString *q = [[url substringFromIndex:14]
            stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
        NSString *dest = SBNormalizeInput(q);
        if (dest) {
            // 載入發出搜尋的那個方塊,不是使用中分頁
            SBTab *src = nil;
            for (NSInteger i = 0; i < [gTabs count]; i++)
                if ([[gTabs objectAtIndex:i] web] == wv) {
                    src = [gTabs objectAtIndex:i];
                    gActive = i;
                }
            if (src) {
                [self loadURL:dest tab:src];
                [self layoutWeb];
                [self refreshChrome];
            } else {
                [self openURL:dest inNewTab:NO];
            }
        }
        return NO;
    }
    if ([url hasPrefix:@"solovconsole://"]) {
        NSString *msg = [[url substringFromIndex:15]
            stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
        if (msg) {
            [gConsole insertObject:msg atIndex:0];
            while ([gConsole count] > 300) [gConsole removeObjectAtIndex:[gConsole count] - 1];
        }
        return NO;
    }
    if (SBIsOnion(url)) {
        [self note:@"iOS 版不支援 .onion（iOS 16 沒有代理 API，無法接 Tor）。"];
        return NO;
    }
    // 下載型檔案攔截
    NSString *low = [url lowercaseString];
    NSArray *exts = [NSArray arrayWithObjects:@".zip", @".deb", @".ipa", @".dmg",
        @".exe", @".apk", @".tar.gz", @".rar", @".7z", @".mp4", @".mp3", nil];
    for (NSString *ext in exts) {
        if ([low hasSuffix:ext] || [low rangeOfString:[ext stringByAppendingString:@"?"]].location != NSNotFound) {
            [self startDownload:url];
            return NO;
        }
    }
    if ([low hasPrefix:@"solov://"] || [low isEqualToString:@"about:blank"]) return YES;
    if ([low hasPrefix:@"http"]) {
        for (SBTab *t in gTabs) if (t.web == wv) t.isStartPage = NO;
    }
    if (![low hasPrefix:@"http"] && ![low hasPrefix:@"about:"] &&
        ![low hasPrefix:@"data:"] && ![low hasPrefix:@"blob:"]) {
        NSURL *u = [NSURL URLWithString:url];
        if (u) [[UIApplication sharedApplication] openURL:u options:nil completionHandler:nil];
        return NO;
    }
    return YES;
}
- (void)startDownload:(NSString *)url {
    NSString *name = [[url componentsSeparatedByString:@"/"] lastObject];
    name = [[name componentsSeparatedByString:@"?"] firstObject];
    if ([name length] == 0) name = @"download";
    NSString *dir = [SBDataDir() stringByAppendingString:@"/Downloads"];
    [[NSFileManager defaultManager] createDirectoryAtPath:dir
        withIntermediateDirectories:YES attributes:nil error:nil];
    NSString *path = [dir stringByAppendingString:[@"/" stringByAppendingString:name]];
    NSMutableDictionary *d = [NSMutableDictionary dictionary];
    [d setObject:name forKey:@"name"];
    [d setObject:@"下載中" forKey:@"state"];
    [d setObject:path forKey:@"path"];
    [gDownloads insertObject:d atIndex:0];
    [self note:[NSString stringWithFormat:@"開始下載 %@", name]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:url]];
    [[[NSURLSession sharedSession] dataTaskWithRequest:req
        completionHandler:^(NSData *data, NSURLResponse *resp, NSError *err) {
            dispatch_async(&_dispatch_main_q, ^{
                if (err || !data) {
                    [d setObject:@"失敗" forKey:@"state"];
                    [self note:[NSString stringWithFormat:@"下載失敗:%@",
                        err ? [err localizedDescription] : @"無資料"]];
                } else {
                    [data writeToFile:path atomically:YES];
                    [d setObject:@"已完成" forKey:@"state"];
                    [self note:[NSString stringWithFormat:@"下載完成:%@", path]];
                }
            });
        }] resume];
}
- (void)webViewDidStartLoad:(UIWebView *)wv {
    SBFileLog([[NSString stringWithFormat:@"nav start %@", [[[wv request] URL] absoluteString]] UTF8String]);
    [_spin startAnimating];
    [self refreshChrome];
}
- (void)webViewDidFinishLoad:(UIWebView *)wv {
    [_spin stopAnimating];
    SBTab *tab = nil;
    for (SBTab *t in gTabs) if (t.web == wv) tab = t;
    NSString *url = [[[wv request] URL] absoluteString] ?: @"";
    NSString *title = [wv stringByEvaluatingJavaScriptFromString:@"document.title"] ?: @"";
    SBFileLog([[NSString stringWithFormat:@"nav finish %@ title=%@", url, title] UTF8String]);
    if (tab) {
        if ([url isEqualToString:@"about:blank"]) {
            tab.isStartPage = YES;
            tab.title = @"新分頁";
        } else {
            if ([url hasPrefix:@"http"]) tab.isStartPage = NO;
            tab.title = title;
        }
        if ([url hasPrefix:@"http"]) {
            NSMutableDictionary *h = [NSMutableDictionary dictionary];
            [h setObject:tab.title forKey:@"title"];
            [h setObject:url forKey:@"url"];
            [h setObject:[NSNumber numberWithDouble:[[NSDate date] timeIntervalSince1970]] forKey:@"at"];
            for (NSInteger i = [gHistory count] - 1; i >= 0; i--)
                if ([[[gHistory objectAtIndex:i] objectForKey:@"url"] isEqualToString:url])
                    [gHistory removeObjectAtIndex:i];
            [gHistory insertObject:h atIndex:0];
            while ([gHistory count] > 500) [gHistory removeObjectAtIndex:[gHistory count] - 1];
            SBSaveJSON(@"history.json", gHistory);
        }
        // console 收集 hook
        [wv stringByEvaluatingJavaScriptFromString:
            @"(function(){if(window.__solovHook)return;window.__solovHook=1;"
            "['log','info','warn','error'].forEach(function(k){var o=console[k];"
            "console[k]=function(){try{var m=k+': '+Array.prototype.map.call(arguments,"
            "function(a){try{return typeof a==='string'?a:JSON.stringify(a)}catch(e){return String(a)}}).join(' ');"
            "var f=document.createElement('iframe');f.style.display='none';"
            "f.src='solovconsole://'+encodeURIComponent(m);document.documentElement.appendChild(f);"
            "setTimeout(function(){f.remove()},0)}catch(e){}return o.apply(console,arguments)};});})()"];
        // 追蹤器攔截(JS 版:移除已知追蹤器元素)
        if ([[gSettings objectForKey:@"blockTrackers"] boolValue]) {
            [wv stringByEvaluatingJavaScriptFromString:
                @"(function(){var ds=['google-analytics.com','googletagmanager.com','doubleclick.net',"
                "'facebook.net','hotjar.com','mixpanel.com','segment.io','amplitude.com','fullstory.com',"
                "'outbrain.com','taboola.com','criteo.com','adnxs.com','clarity.ms'];"
                "document.querySelectorAll('script[src],iframe[src],img[src]').forEach(function(e){"
                "var s=e.src||'';for(var i=0;i<ds.length;i++){if(s.indexOf(ds[i])>=0){e.remove();break}}})})()"];
        }
        [self applyScripts:tab];
    }
    [self refreshChrome];
}
- (void)webView:(UIWebView *)wv didFailLoadWithError:(NSError *)err {
    [_spin stopAnimating];
    SBFileLog([[NSString stringWithFormat:@"nav fail %@ %@",
        [[[wv request] URL] absoluteString], [err localizedDescription]] UTF8String]);
    if (wv == SBActiveTab().web && [err code] != -999)
        [self note:[NSString stringWithFormat:@"載入失敗:%@", [err localizedDescription]]];
}
- (void)applyScripts:(SBTab *)tab {
    NSString *url = [[[tab.web request] URL] absoluteString] ?: @"";
    if (![url hasPrefix:@"http"]) return;
    for (NSDictionary *s in gScripts) {
        if (![[s objectForKey:@"enabled"] boolValue]) continue;
        if (!SBScriptMatches([s objectForKey:@"match"], url)) continue;
        NSString *code = [s objectForKey:@"code"] ?: @"";
        NSString *wrapped = [NSString stringWithFormat:
            @"(async () => { try { %@ } catch(e) { console.error('[SolovScript] ' + e); } })();", code];
        [tab.web evaluateJavaScript:wrapped completionHandler:nil];
    }
}
@end

// ---------------------------------------------------------------- 分頁清單
@implementation SBTabsVC
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    NSMutableArray *rows = [NSMutableArray array];
    NSInteger i = 0;
    for (SBTab *t in gTabs) {
        NSMutableDictionary *r = [NSMutableDictionary dictionary];
        [r setObject:[NSString stringWithFormat:@"%@%@", i == gActive ? @"● " : @"",
            [t.title length] ? t.title : @"新分頁"] forKey:@"title"];
        [r setObject:t.isStartPage ? @"起始頁" :
            ([[[t.web request] URL] absoluteString] ?: @"") forKey:@"sub"];
        [rows addObject:r];
        i++;
    }
    NSMutableDictionary *add = [NSMutableDictionary dictionary];
    [add setObject:@"＋ 新增分頁" forKey:@"title"];
    [rows addObject:add];
    if ([gClosed count]) {
        NSMutableDictionary *r = [NSMutableDictionary dictionary];
        [r setObject:@"↩ 重新開啟已關閉的分頁" forKey:@"title"];
        [r setObject:[gClosed objectAtIndex:0] forKey:@"sub"];
        [rows addObject:r];
    }
    [self setRows:rows target:self action:@selector(picked:)];
}
- (void)picked:(NSNumber *)idx {
    NSInteger i = [idx integerValue];
    if (i == (NSInteger)[gTabs count]) {
        [gBrowser openURL:nil inNewTab:YES];
    } else if (i > (NSInteger)[gTabs count]) {
        NSString *u = [gClosed objectAtIndex:0];
        [gClosed removeObjectAtIndex:0];
        [gBrowser openURL:u inNewTab:YES];
    } else {
        UIAlertController *a = [UIAlertController alertControllerWithTitle:nil
            message:nil preferredStyle:UIAlertControllerStyleActionSheet];
        [a addAction:[UIAlertAction actionWithTitle:@"切換到這個分頁" style:UIAlertActionStyleDefault
            handler:^(UIAlertAction *x) {
                gActive = i;
                [[gTabs objectAtIndex:i] setHidden:NO];
                [gBrowser layoutWeb];
                [gBrowser refreshChrome];
                [self.navigationController popViewControllerAnimated:YES];
            }]];
        [a addAction:[UIAlertAction actionWithTitle:@"關閉這個分頁" style:UIAlertActionStyleDestructive
            handler:^(UIAlertAction *x) {
                [gBrowser closeTabAt:i];
                [self viewWillAppear:NO];
            }]];
        [a addAction:[UIAlertAction actionWithTitle:@"複製分頁" style:UIAlertActionStyleDefault
            handler:^(UIAlertAction *x) {
                SBTab *t = [gTabs objectAtIndex:i];
                [gBrowser openURL:t.isStartPage ? @"solov://newtab" :
                    [[[t.web request] URL] absoluteString] inNewTab:YES];
                [self.navigationController popViewControllerAnimated:YES];
            }]];
        [a addAction:[UIAlertAction actionWithTitle:@"收起 / 放回畫面" style:UIAlertActionStyleDefault
            handler:^(UIAlertAction *x) {
                SBTab *t = [gTabs objectAtIndex:i];
                NSInteger visible = 0;
                for (SBTab *x2 in gTabs) if (!x2.hidden) visible++;
                if (!t.hidden && visible <= 1) {
                    [gBrowser note:@"至少保留一個分頁在畫面上"];
                    return;
                }
                t.hidden = !t.hidden;
                if (t.hidden && i == gActive)
                    for (NSInteger j = 0; j < [gTabs count]; j++)
                        if (![[gTabs objectAtIndex:j] hidden]) { gActive = j; break; }
                [gBrowser layoutWeb];
                [gBrowser refreshChrome];
                [self viewWillAppear:NO];
            }]];
        [a addAction:[UIAlertAction actionWithTitle:@"自動重新整理（循環 關/10秒/30秒/1分/5分）"
            style:UIAlertActionStyleDefault handler:^(UIAlertAction *x) {
                SBTab *t = [gTabs objectAtIndex:i];
                NSArray *opts = [NSArray arrayWithObjects:@0, @10, @30, @60, @300, nil];
                NSInteger cur = [opts indexOfObject:[NSNumber numberWithInteger:t.autoRefresh]];
                if (cur == NSNotFound) cur = 0;
                t.autoRefresh = [[opts objectAtIndex:(cur + 1) % [opts count]] integerValue];
                t.lastRefresh = [[NSDate date] timeIntervalSince1970];
                [gBrowser note:t.autoRefresh ?
                    [NSString stringWithFormat:@"每 %ld 秒自動重新整理", (long)t.autoRefresh]
                    : @"已關閉自動重新整理"];
            }]];
        [a addAction:[UIAlertAction actionWithTitle:@"靜音 / 取消靜音（頁面媒體）"
            style:UIAlertActionStyleDefault handler:^(UIAlertAction *x) {
                SBTab *t = [gTabs objectAtIndex:i];
                [t.web evaluateJavaScript:
                    @"document.querySelectorAll('video,audio').forEach(m=>m.muted=!m.muted);'ok'"
                    completionHandler:nil];
            }]];
        [a addAction:[UIAlertAction actionWithTitle:@"關閉其他分頁" style:UIAlertActionStyleDestructive
            handler:^(UIAlertAction *x) {
                SBTab *keep = [gTabs objectAtIndex:i];
                for (SBTab *t in gTabs) if (t != keep) {
                    [t.web removeFromSuperview];
                    [t.head removeFromSuperview];
                }
                [gTabs removeAllObjects];
                [gTabs addObject:keep];
                keep.hidden = NO;
                gActive = 0;
                [gBrowser layoutWeb];
                [gBrowser refreshChrome];
                [self viewWillAppear:NO];
            }]];
        [a addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel handler:nil]];
        [self presentViewController:a animated:YES completion:nil];
        return;
    }
    [self.navigationController popViewControllerAnimated:YES];
}
@end

// ---------------------------------------------------------------- 書籤/歷史
@implementation SBLibraryVC
- (void)setHistory:(BOOL)h { _history = h; }
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    NSArray *src = _history ? gHistory : gBookmarks;
    NSMutableArray *rows = [NSMutableArray array];
    for (NSDictionary *it in src) {
        NSMutableDictionary *r = [NSMutableDictionary dictionary];
        [r setObject:[it objectForKey:@"title"] ?: [it objectForKey:@"url"] forKey:@"title"];
        [r setObject:[it objectForKey:@"url"] ?: @"" forKey:@"sub"];
        [rows addObject:r];
    }
    if (_history && [rows count]) {
        NSMutableDictionary *r = [NSMutableDictionary dictionary];
        [r setObject:@"清除全部歷史" forKey:@"title"];
        [rows addObject:r];
    }
    if (!_history) {
        NSMutableDictionary *r = [NSMutableDictionary dictionary];
        [r setObject:@"匯出書籤（HTML，存到 Downloads）" forKey:@"title"];
        [rows addObject:r];
        NSMutableDictionary *r2 = [NSMutableDictionary dictionary];
        [r2 setObject:@"匯入書籤（貼上 HTML）" forKey:@"title"];
        [rows addObject:r2];
    }
    [self setRows:rows target:self action:@selector(picked:)];
    // 右上角切換書籤/歷史
    self.navigationItem.rightBarButtonItem = [[UIBarButtonItem alloc]
        initWithTitle:_history ? @"書籤" : @"歷史" style:UIBarButtonItemStylePlain
        target:self action:@selector(switchMode)];
}
- (void)switchMode {
    _history = !_history;
    self.title = _history ? @"歷史紀錄" : @"書籤";
    [self viewWillAppear:NO];
}
- (void)picked:(NSNumber *)idx {
    NSInteger i = [idx integerValue];
    NSArray *src = _history ? gHistory : gBookmarks;
    if (!_history && i == (NSInteger)[src count]) {
        NSMutableString *html = [NSMutableString stringWithString:
            @"<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV=\"Content-Type\" CONTENT=\"text/html; charset=UTF-8\">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n"];
        for (NSDictionary *bm in gBookmarks)
            [html appendFormat:@"<DT><A HREF=\"%@\">%@</A>\n",
                [bm objectForKey:@"url"], [bm objectForKey:@"title"]];
        [html appendString:@"</DL><p>\n"];
        NSString *dir = [SBDataDir() stringByAppendingString:@"/Downloads"];
        [[NSFileManager defaultManager] createDirectoryAtPath:dir
            withIntermediateDirectories:YES attributes:nil error:nil];
        NSString *path = [dir stringByAppendingString:@"/bookmarks.html"];
        [html writeToFile:path atomically:YES encoding:NSUTF8StringEncoding error:nil];
        [gBrowser note:[@"已匯出：" stringByAppendingString:path]];
        return;
    }
    if (!_history && i > (NSInteger)[src count]) {
        UIAlertController *a = [UIAlertController alertControllerWithTitle:@"匯入書籤"
            message:@"貼上書籤 HTML 內容" preferredStyle:UIAlertControllerStyleAlert];
        [a addTextFieldWithConfigurationHandler:^(UITextField *f) { f.placeholder = @"<A HREF=…>"; }];
        [a addAction:[UIAlertAction actionWithTitle:@"匯入" style:UIAlertActionStyleDefault
            handler:^(UIAlertAction *x) {
                NSString *html = [[[a textFields] firstObject] text] ?: @"";
                NSInteger added = 0;
                for (NSString *part in [html componentsSeparatedByString:@"HREF=\""]) {
                    if ([part length] < 8) continue;
                    NSString *url = [[part componentsSeparatedByString:@"\""] firstObject];
                    if (![url hasPrefix:@"http"]) continue;
                    BOOL dup = NO;
                    for (NSDictionary *bm in gBookmarks)
                        if ([[bm objectForKey:@"url"] isEqualToString:url]) dup = YES;
                    if (dup) continue;
                    NSMutableDictionary *bm = [NSMutableDictionary dictionary];
                    [bm setObject:url forKey:@"title"];
                    [bm setObject:url forKey:@"url"];
                    [gBookmarks addObject:bm];
                    added++;
                }
                SBSaveJSON(@"bookmarks.json", gBookmarks);
                [gBrowser note:[NSString stringWithFormat:@"匯入 %ld 個書籤", (long)added]];
                [self viewWillAppear:NO];
            }]];
        [a addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel handler:nil]];
        [self presentViewController:a animated:YES completion:nil];
        return;
    }
    if (_history && i >= (NSInteger)[src count]) {
        [gHistory removeAllObjects];
        SBSaveJSON(@"history.json", gHistory);
        [self viewWillAppear:NO];
        return;
    }
    if (i < 0 || i >= (NSInteger)[src count]) return;
    NSString *url = [[src objectAtIndex:i] objectForKey:@"url"];
    UIAlertController *a = [UIAlertController alertControllerWithTitle:nil
        message:url preferredStyle:UIAlertControllerStyleActionSheet];
    [a addAction:[UIAlertAction actionWithTitle:@"開啟" style:UIAlertActionStyleDefault
        handler:^(UIAlertAction *x) {
            [gBrowser openURL:url inNewTab:NO];
            [self.navigationController popViewControllerAnimated:YES];
        }]];
    [a addAction:[UIAlertAction actionWithTitle:@"在新分頁開啟" style:UIAlertActionStyleDefault
        handler:^(UIAlertAction *x) {
            [gBrowser openURL:url inNewTab:YES];
            [self.navigationController popViewControllerAnimated:YES];
        }]];
    [a addAction:[UIAlertAction actionWithTitle:@"刪除" style:UIAlertActionStyleDestructive
        handler:^(UIAlertAction *x) {
            NSMutableArray *arr = _history ? gHistory : gBookmarks;
            [arr removeObjectAtIndex:i];
            SBSaveJSON(_history ? @"history.json" : @"bookmarks.json", arr);
            [self viewWillAppear:NO];
        }]];
    [a addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:a animated:YES completion:nil];
}
@end

// ---------------------------------------------------------------- 腳本
@implementation SBScriptsVC
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    NSMutableArray *rows = [NSMutableArray array];
    for (NSDictionary *s in gScripts) {
        NSMutableDictionary *r = [NSMutableDictionary dictionary];
        [r setObject:[NSString stringWithFormat:@"%@ %@",
            [[s objectForKey:@"enabled"] boolValue] ? @"●" : @"○",
            [s objectForKey:@"name"] ?: @"未命名"] forKey:@"title"];
        NSString *m = SBTrim([s objectForKey:@"match"]);
        [r setObject:[m length] ? m : @"所有網頁" forKey:@"sub"];
        [rows addObject:r];
    }
    NSMutableDictionary *add = [NSMutableDictionary dictionary];
    [add setObject:@"＋ 新增腳本" forKey:@"title"];
    [add setObject:@"貼上 JavaScript，套用到顯示中的分頁" forKey:@"sub"];
    [rows addObject:add];
    [self setRows:rows target:self action:@selector(picked:)];
}
- (void)picked:(NSNumber *)idx {
    NSInteger i = [idx integerValue];
    SBScriptEditVC *vc = [[SBScriptEditVC alloc] init];
    [vc setIndex:i >= (NSInteger)[gScripts count] ? -1 : i];
    vc.title = i >= (NSInteger)[gScripts count] ? @"新增腳本" : @"編輯腳本";
    [self.navigationController pushViewController:vc animated:YES];
}
@end

@implementation SBScriptEditVC
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    [self.navigationController setNavigationBarHidden:NO animated:animated];
}
- (void)setIndex:(NSInteger)i { _index = i; }
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor systemBackgroundColor];
    NSDictionary *s = _index >= 0 ? [gScripts objectAtIndex:_index] : nil;
    _nameF = SBField(@"腳本名稱", NO);
    _nameF.text = [s objectForKey:@"name"] ?: @"";
    _matchF = SBField(@"只在這些網址執行（留空=全部；例 *.youtube.com, !example.com）", NO);
    _matchF.text = [s objectForKey:@"match"] ?: @"";
    _codeV = [[UITextView alloc] initWithFrame:CGRectMake(0, 0, 100, 200)];
    _codeV.font = [UIFont systemFontOfSize:13];
    _codeV.backgroundColor = [UIColor secondarySystemBackgroundColor];
    _codeV.text = [s objectForKey:@"code"] ?: @"// 在這裡寫 JavaScript\n";
    _enabledS = [[UISwitch alloc] initWithFrame:CGRectMake(0, 0, 51, 31)];
    _enabledS.on = s ? [[s objectForKey:@"enabled"] boolValue] : YES;
    UILabel *enL = SBLabel(@"啟用", 15, NO);
    enL.tag = 5;
    UIButton *save = SBPrimaryButton(@"儲存", self, @selector(save));
    UIButton *run = SBButton(@"立即執行一次", self, @selector(runNow));
    UIButton *del = SBButton(@"刪除", self, @selector(remove));
    [del setTitleColor:[UIColor systemGrayColor] forState:UIControlStateNormal];
    save.tag = 6; run.tag = 7; del.tag = 8;
    _nameF.tag = 1; _matchF.tag = 2; _codeV.tag = 3; _enabledS.tag = 4;
    for (UIView *v in [NSArray arrayWithObjects:_nameF, _matchF, _codeV, _enabledS, enL, save, run, del, nil])
        [self.view addSubview:v];
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGFloat w = self.view.bounds.size.width;
    CGFloat y = self.view.safeAreaInsets.top + 8;
    _nameF.frame = CGRectMake(12, y, w - 24, 38); y += 46;
    _matchF.frame = CGRectMake(12, y, w - 24, 38); y += 46;
    _codeV.frame = CGRectMake(12, y, w - 24, self.view.bounds.size.height - y - 130);
    y += _codeV.frame.size.height + 10;
    _enabledS.frame = CGRectMake(12, y, 51, 31);
    for (UIView *v in [self.view subviews]) {
        if (v.tag == 5) v.frame = CGRectMake(72, y + 4, 60, 24);
        if (v.tag == 6) v.frame = CGRectMake(12, y + 42, (w - 36) / 3, 40);
        if (v.tag == 7) v.frame = CGRectMake(18 + (w - 36) / 3, y + 42, (w - 36) / 3, 40);
        if (v.tag == 8) v.frame = CGRectMake(24 + (w - 36) * 2 / 3, y + 42, (w - 36) / 3, 40);
    }
}
- (NSMutableDictionary *)collect {
    NSMutableDictionary *d = [NSMutableDictionary dictionary];
    [d setObject:SBTrim(_nameF.text) forKey:@"name"];
    [d setObject:SBTrim(_matchF.text) forKey:@"match"];
    [d setObject:_codeV.text ?: @"" forKey:@"code"];
    [d setObject:[NSNumber numberWithBool:_enabledS.on] forKey:@"enabled"];
    return d;
}
- (void)save {
    NSMutableDictionary *d = [self collect];
    // Tampermonkey 檔頭:@name / @match / @include / @exclude
    NSString *code = [d objectForKey:@"code"];
    if ([code rangeOfString:@"==UserScript=="].location != NSNotFound) {
        NSMutableArray *rules = [NSMutableArray array];
        for (NSString *line in [code componentsSeparatedByString:@"\n"]) {
            NSString *l = SBTrim(line);
            if ([l hasPrefix:@"// @name"] && [[d objectForKey:@"name"] length] == 0)
                [d setObject:SBTrim([l substringFromIndex:8]) forKey:@"name"];
            else if ([l hasPrefix:@"// @match"])
                [rules addObject:SBTrim([l substringFromIndex:9])];
            else if ([l hasPrefix:@"// @include"])
                [rules addObject:SBTrim([l substringFromIndex:11])];
            else if ([l hasPrefix:@"// @exclude"])
                [rules addObject:[@"!" stringByAppendingString:SBTrim([l substringFromIndex:11])]];
        }
        if ([rules count] && [[d objectForKey:@"match"] length] == 0)
            [d setObject:[rules componentsJoinedByString:@", "] forKey:@"match"];
    }
    if ([[d objectForKey:@"name"] length] == 0) [d setObject:@"未命名腳本" forKey:@"name"];
    if (_index >= 0) [gScripts replaceObjectAtIndex:_index withObject:d];
    else { [gScripts addObject:d]; _index = [gScripts count] - 1; }
    SBSaveJSON(@"scripts.json", gScripts);
    [gBrowser note:@"已儲存，啟用中的腳本會套用到目前分頁"];
    // 立刻套用到目前分頁
    SBTab *tab = SBActiveTab();
    if (tab) {
        NSString *url = [[[tab.web request] URL] absoluteString] ?: @"";
        if (_enabledS.on && SBScriptMatches([d objectForKey:@"match"], url)) {
            [tab.web evaluateJavaScript:[NSString stringWithFormat:
                @"(async () => { try { %@ } catch(e) { console.error(e); } })();",
                [d objectForKey:@"code"]] completionHandler:nil];
        }
    }
}
- (void)runNow {
    SBTab *tab = SBActiveTab();
    if (!tab) return;
    [tab.web evaluateJavaScript:[NSString stringWithFormat:
        @"(async () => { try { %@ } catch(e) { console.error(e); } })();", _codeV.text ?: @""]
        completionHandler:^(id r, NSError *e) {
            [gBrowser note:e ? [NSString stringWithFormat:@"執行錯誤:%@", [e localizedDescription]]
                             : @"已在目前分頁執行"];
        }];
}
- (void)remove {
    if (_index < 0) return;
    [gScripts removeObjectAtIndex:_index];
    SBSaveJSON(@"scripts.json", gScripts);
    [self.navigationController popViewControllerAnimated:YES];
}
@end

// ---------------------------------------------------------------- AI 助手
@implementation SBAIVC
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    [self.navigationController setNavigationBarHidden:NO animated:animated];
}
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor systemBackgroundColor];
    _log = [[UITextView alloc] initWithFrame:CGRectMake(0, 0, 100, 200)];
    _log.editable = NO;
    _log.font = [UIFont systemFontOfSize:14];
    _log.backgroundColor = [UIColor secondarySystemBackgroundColor];
    _log.text = @"輸入任務，AI 會操作目前的分頁完成它。\n第一次使用請先到「設定」填 API Key 與模型。\n任務與頁面文字會傳送到你選的 AI 端點；密碼欄位不會被讀取或填寫。\n";
    _taskF = SBField(@"輸入任務，例如：在搜尋欄輸入天氣並搜尋", NO);
    _autoS = [[UISwitch alloc] initWithFrame:CGRectMake(0, 0, 51, 31)];
    _autoS.on = [[gAI objectForKey:@"autoRun"] boolValue];
    UILabel *autoL = SBLabel(@"自動執行（高風險仍會確認）", 14, NO);
    autoL.tag = 5;
    UIButton *run = SBPrimaryButton(@"執行", self, @selector(startTask));
    UIButton *stop = SBButton(@"停止", self, @selector(stopTask));
    run.tag = 6; stop.tag = 7;
    _log.tag = 1; _taskF.tag = 2; _autoS.tag = 4;
    for (UIView *v in [NSArray arrayWithObjects:_log, _taskF, _autoS, autoL, run, stop, nil])
        [self.view addSubview:v];
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGFloat w = self.view.bounds.size.width;
    CGFloat h = self.view.bounds.size.height;
    CGFloat top = self.view.safeAreaInsets.top + 8;
    _log.frame = CGRectMake(12, top, w - 24, h - top - 168);
    _taskF.frame = CGRectMake(12, h - 160, w - 24, 40);
    _autoS.frame = CGRectMake(12, h - 112, 51, 31);
    for (UIView *v in [self.view subviews]) {
        if (v.tag == 5) v.frame = CGRectMake(72, h - 108, w - 84, 24);
        if (v.tag == 6) v.frame = CGRectMake(12, h - 72, (w - 32) / 2, 44);
        if (v.tag == 7) v.frame = CGRectMake(20 + (w - 32) / 2, h - 72, (w - 32) / 2, 44);
    }
}
- (void)log:(NSString *)s {
    _log.text = [_log.text stringByAppendingString:[s stringByAppendingString:@"\n"]];
}
- (NSString *)resource:(NSString *)name {
    NSString *path = [[NSBundle mainBundle] pathForResource:name ofType:nil];
    if (!path) return @"";
    return [NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:nil] ?: @"";
}
- (void)stopTask { _running = NO; [self log:@"已停止。"]; }
- (void)startTask {
    NSString *task = SBTrim(_taskF.text);
    if ([task length] == 0 || _running) return;
    NSString *base = SBTrim([gAI objectForKey:@"base"]);
    NSString *key = SBTrim([gAI objectForKey:@"key"]);
    NSString *model = SBTrim([gAI objectForKey:@"model"]);
    if ([base length] == 0 || [model length] == 0 ||
        ([key length] == 0 && [base rangeOfString:@"localhost"].location == NSNotFound &&
         [base rangeOfString:@"127.0.0.1"].location == NSNotFound)) {
        [self log:@"✖ 尚未設定 API：請到「設定」填端點、API Key 與模型。"];
        return;
    }
    [gAI setObject:[NSNumber numberWithBool:_autoS.on] forKey:@"autoRun"];
    SBSaveJSON(@"ai.json", gAI);
    _task = task;
    _step = 0;
    _hist = [NSMutableArray array];
    _running = YES;
    [self log:[NSString stringWithFormat:@"▶ %@", task]];
    [self aiStep];
}
- (void)aiStep {
    if (!_running) return;
    if (_step >= 15) { _running = NO; [self log:@"已達步數上限（15）。"]; return; }
    _step++;
    SBTab *tab = SBActiveTab();
    if (!tab) { _running = NO; return; }
    [self log:[NSString stringWithFormat:@"第 %ld 步 · 讀取頁面", (long)_step]];
    NSString *snapJS = [self resource:@"ai-snapshot.js"];
    [tab.web evaluateJavaScript:snapJS completionHandler:^(id result, NSError *err) {
        if (!self->_running) return;
        if (err || ![result isKindOfClass:[NSDictionary class]]) {
            self->_running = NO;
            [self log:[NSString stringWithFormat:@"✖ 讀取頁面失敗:%@",
                err ? [err localizedDescription] : @"未知"]];
            return;
        }
        NSString *snapText = [result objectForKey:@"text"] ?: @"";
        [self askAI:snapText tab:tab];
    }];
}
- (void)askAI:(NSString *)snapText tab:(SBTab *)tab {
    NSString *base = SBTrim([gAI objectForKey:@"base"]);
    while ([base hasSuffix:@"/"]) base = [base substringToIndex:[base length] - 1];
    NSString *key = SBTrim([gAI objectForKey:@"key"]);
    NSString *model = SBTrim([gAI objectForKey:@"model"]);
    BOOL anthropic = [[gAI objectForKey:@"proto"] isEqualToString:@"anthropic"];
    NSString *sys = [self resource:@"ai-system-prompt.txt"];
    NSMutableString *user = [NSMutableString stringWithFormat:@"Task: %@\n", _task];
    if ([_hist count]) {
        [user appendString:@"Previous steps:\n"];
        for (NSString *h in _hist) [user appendFormat:@"- %@\n", h];
    }
    [user appendFormat:@"\nCurrent page snapshot:\n%@", snapText];

    NSMutableDictionary *body = [NSMutableDictionary dictionary];
    [body setObject:model forKey:@"model"];
    NSString *urlStr;
    NSMutableURLRequest *req;
    if (anthropic) {
        urlStr = [base stringByAppendingString:@"/messages"];
        [body setObject:sys forKey:@"system"];
        [body setObject:[NSNumber numberWithInteger:2048] forKey:@"max_tokens"];
        NSMutableDictionary *m = [NSMutableDictionary dictionary];
        [m setObject:@"user" forKey:@"role"];
        [m setObject:user forKey:@"content"];
        [body setObject:[NSArray arrayWithObject:m] forKey:@"messages"];
        req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlStr]];
        [req setValue:key forHTTPHeaderField:@"x-api-key"];
        [req setValue:@"2023-06-01" forHTTPHeaderField:@"anthropic-version"];
    } else {
        urlStr = [base stringByAppendingString:@"/chat/completions"];
        NSMutableDictionary *m1 = [NSMutableDictionary dictionary];
        [m1 setObject:@"system" forKey:@"role"]; [m1 setObject:sys forKey:@"content"];
        NSMutableDictionary *m2 = [NSMutableDictionary dictionary];
        [m2 setObject:@"user" forKey:@"role"]; [m2 setObject:user forKey:@"content"];
        [body setObject:[NSArray arrayWithObjects:m1, m2, nil] forKey:@"messages"];
        req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlStr]];
        if ([key length])
            [req setValue:[@"Bearer " stringByAppendingString:key] forHTTPHeaderField:@"Authorization"];
    }
    [req setHTTPMethod:@"POST"];
    [req setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    [req setTimeoutInterval:180];
    [req setHTTPBody:[NSJSONSerialization dataWithJSONObject:body options:0 error:nil]];
    [self log:@"詢問 AI…"];
    [[[NSURLSession sharedSession] dataTaskWithRequest:req
        completionHandler:^(NSData *data, NSURLResponse *resp, NSError *err) {
            dispatch_async(&_dispatch_main_q, ^{
                if (!self->_running) return;
                if (err || !data) {
                    self->_running = NO;
                    [self log:[NSString stringWithFormat:@"✖ API 失敗:%@",
                        err ? [err localizedDescription] : @"無回應"]];
                    return;
                }
                id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
                NSString *text = nil;
                if (anthropic) {
                    NSArray *content = [json objectForKey:@"content"];
                    if ([content count]) text = [[content firstObject] objectForKey:@"text"];
                } else {
                    NSArray *choices = [json objectForKey:@"choices"];
                    if ([choices count])
                        text = [[[choices firstObject] objectForKey:@"message"] objectForKey:@"content"];
                }
                if (!text) {
                    self->_running = NO;
                    NSString *raw = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
                    [self log:[NSString stringWithFormat:@"✖ API 回應看不懂:%@",
                        [raw length] > 300 ? [raw substringToIndex:300] : raw]];
                    return;
                }
                [self handlePlan:text tab:tab];
            });
        }] resume];
}
- (void)handlePlan:(NSString *)text tab:(SBTab *)tab {
    // 擷取第一個 {...} JSON
    NSRange open = [text rangeOfString:@"{"];
    NSRange close = [text rangeOfString:@"}"];
    NSDictionary *plan = nil;
    if (open.location != NSNotFound) {
        // 從最後一個 } 往回試
        for (NSInteger end = [text length]; end > (NSInteger)open.location; end--) {
            NSString *cand = [text substringWithRange:NSMakeRange(open.location, end - open.location)];
            id obj = [NSJSONSerialization JSONObjectWithData:
                [cand dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
            if ([obj isKindOfClass:[NSDictionary class]]) { plan = obj; break; }
        }
    }
    (void)close;
    if (!plan) {
        _running = NO;
        [self log:@"✖ AI 沒有回傳有效的 JSON 計畫。"];
        return;
    }
    NSString *thought = [plan objectForKey:@"thought"];
    if ([thought length]) [self log:[NSString stringWithFormat:@"💭 %@", thought]];
    NSArray *actions = [plan objectForKey:@"actions"];
    if (![actions isKindOfClass:[NSArray class]]) actions = [NSArray array];
    if ([actions count] == 0 || [[plan objectForKey:@"done"] boolValue]) {
        _running = NO;
        NSString *summary = [plan objectForKey:@"summary"];
        [self log:[NSString stringWithFormat:@"✔ %@",
            [summary length] ? summary : @"完成了。"]];
        return;
    }
    if ([actions count] > 5) actions = [actions subarrayWithRange:NSMakeRange(0, 5)];
    NSString *inspectJS = [[self resource:@"ai-inspect.js"]
        stringByReplacingOccurrencesOfString:@"__ACTIONS_JSON__" withString:SBJSONStr(actions)];
    [tab.web evaluateJavaScript:inspectJS completionHandler:^(id result, NSError *err) {
        if (!self->_running) return;
        NSArray *info = [result isKindOfClass:[NSArray class]] ? result : [NSArray array];
        BOOL risky = NO;
        NSMutableString *labels = [NSMutableString string];
        for (NSDictionary *it in info) {
            if ([[it objectForKey:@"risky"] boolValue]) risky = YES;
            [labels appendFormat:@"• %@\n", [it objectForKey:@"label"] ?: @""];
        }
        if (!self->_autoS.on || risky) {
            UIAlertController *a = [UIAlertController
                alertControllerWithTitle:risky ? @"高風險操作確認" : @"執行這些動作？"
                message:labels preferredStyle:UIAlertControllerStyleAlert];
            [a addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel
                handler:^(UIAlertAction *x) {
                    self->_running = NO;
                    [self log:@"已取消。"];
                }]];
            [a addAction:[UIAlertAction actionWithTitle:@"執行" style:UIAlertActionStyleDefault
                handler:^(UIAlertAction *x) { [self execActions:actions index:0 tab:tab]; }]];
            [self presentViewController:a animated:YES completion:nil];
        } else {
            [self execActions:actions index:0 tab:tab];
        }
    }];
}
- (void)execActions:(NSArray *)actions index:(NSInteger)i tab:(SBTab *)tab {
    if (!_running) return;
    if (i >= (NSInteger)[actions count]) {
        // 等頁面穩定後下一步
        dispatch_async(&_dispatch_main_q, ^{
            [self performSelector:@selector(aiStep) withObject:nil afterDelay:0.8];
        });
        return;
    }
    NSDictionary *action = [actions objectAtIndex:i];
    NSString *execJS = [[self resource:@"ai-exec.js"]
        stringByReplacingOccurrencesOfString:@"__ACTION_JSON__" withString:SBJSONStr(action)];
    [tab.web evaluateJavaScript:execJS completionHandler:^(id result, NSError *err) {
        if (!self->_running) return;
        NSDictionary *r = [result isKindOfClass:[NSDictionary class]] ? result : nil;
        NSString *label = [r objectForKey:@"label"] ?: [action objectForKey:@"type"];
        BOOL ok = r && [[r objectForKey:@"ok"] boolValue];
        [self log:[NSString stringWithFormat:@"%@ %@", ok ? @"▸" : @"✖", label]];
        if (!ok && [r objectForKey:@"message"])
            [self log:[NSString stringWithFormat:@"  %@", [r objectForKey:@"message"]]];
        [self->_hist addObject:[NSString stringWithFormat:@"%@ (%@)", label, ok ? @"ok" : @"failed"]];
        BOOL nav = r && [[r objectForKey:@"nav"] boolValue];
        if (nav) {
            dispatch_async(&_dispatch_main_q, ^{
                [self performSelector:@selector(aiStep) withObject:nil afterDelay:1.2];
            });
        } else {
            [self execActions:actions index:i + 1 tab:tab];
        }
    }];
}
@end

// ---------------------------------------------------------------- 開發者工具
@implementation SBDevVC
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    [self.navigationController setNavigationBarHidden:NO animated:animated];
}
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor systemBackgroundColor];
    _out = [[UITextView alloc] initWithFrame:CGRectMake(0, 0, 100, 200)];
    _out.editable = NO;
    _out.font = [UIFont systemFontOfSize:13];
    _out.backgroundColor = [UIColor secondarySystemBackgroundColor];
    _evalF = SBField(@"在目前分頁執行 JS，例如 document.title", NO);
    NSArray *btns = [NSArray arrayWithObjects:
        [NSArray arrayWithObjects:@"頁面資訊", @"pageInfo", nil],
        [NSArray arrayWithObjects:@"Console 日誌", @"showConsole", nil],
        [NSArray arrayWithObjects:@"執行 JS", @"runEval", nil],
        [NSArray arrayWithObjects:@"截圖存檔", @"screenshot", nil],
        [NSArray arrayWithObjects:@"檢視原始碼", @"viewSource", nil],
        [NSArray arrayWithObjects:@"元素挑選器", @"picker", nil],
        [NSArray arrayWithObjects:@"清除本站資料", @"clearSite", nil],
        [NSArray arrayWithObjects:@"工具箱", @"toolbox", nil],
        [NSArray arrayWithObjects:@"下載清單", @"showDownloads", nil], nil];
    _out.tag = 1; _evalF.tag = 2;
    [self.view addSubview:_out];
    [self.view addSubview:_evalF];
    NSInteger i = 0;
    for (NSArray *b in btns) {
        UIButton *btn = SBButton([b objectAtIndex:0], self,
            NSSelectorFromString([b objectAtIndex:1]));
        btn.tag = 10 + i;
        [[btn titleLabel] setFont:[UIFont systemFontOfSize:14]];
        [self.view addSubview:btn];
        i++;
    }
    _out.text = @"開發者工具（iOS 子集）：頁面資訊、Console、JS、截圖/PDF、清除本站資料、工具箱。\n網路紀錄與裝置模擬在 iOS WKWebView 無法取得，已移除。";
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGFloat w = self.view.bounds.size.width;
    CGFloat h = self.view.bounds.size.height;
    CGFloat top = self.view.safeAreaInsets.top + 8;
    _out.frame = CGRectMake(12, top, w - 24, h - top - 234);
    _evalF.frame = CGRectMake(12, h - 226, w - 24, 38);
    for (UIView *v in [self.view subviews]) {
        if (v.tag >= 10) {
            NSInteger i = v.tag - 10;
            CGFloat bw = (w - 36) / 4;
            v.frame = CGRectMake(12 + (i % 4) * (bw + 4), h - 178 + (i / 4) * 46, bw, 42);
        }
    }
}
- (void)pageInfo {
    NSString *js = @"JSON.stringify({url:location.href,title:document.title,ua:navigator.userAgent,"
        "viewport:innerWidth+'x'+innerHeight,dpr:devicePixelRatio,"
        "nodes:document.getElementsByTagName('*').length,"
        "ls:Object.keys(localStorage),cookies:document.cookie?document.cookie.split(';').map(c=>c.trim().split('=')[0]):[]},null,2)";
    [SBActiveTab().web evaluateJavaScript:js completionHandler:^(id r, NSError *e) {
        self->_out.text = e ? [e localizedDescription] : [NSString stringWithFormat:@"%@", r];
    }];
}
- (void)showConsole {
    _out.text = [gConsole count] ? [gConsole componentsJoinedByString:@"\n"]
        : @"還沒有 console 輸出。";
}
- (void)runEval {
    NSString *code = SBTrim(_evalF.text);
    if ([code length] == 0) return;
    NSString *js = [NSString stringWithFormat:
        @"(async()=>{try{const v=await (%@);return v===undefined?'undefined':(typeof v==='string'?v:JSON.stringify(v,null,2))}catch(e){return '✖ '+e}})()",
        code];
    [SBActiveTab().web evaluateJavaScript:js completionHandler:^(id r, NSError *e) {
        self->_out.text = e ? [NSString stringWithFormat:@"✖ %@", [e localizedDescription]]
            : [NSString stringWithFormat:@"%@", r];
    }];
}
- (NSString *)savePath:(NSString *)name {
    NSString *dir = [SBDataDir() stringByAppendingString:@"/Downloads"];
    [[NSFileManager defaultManager] createDirectoryAtPath:dir
        withIntermediateDirectories:YES attributes:nil error:nil];
    return [dir stringByAppendingString:[@"/" stringByAppendingString:name]];
}
- (void)screenshot {
    UIWebView *wv = SBActiveTab().web;
    UIGraphicsBeginImageContextWithOptions(wv.bounds.size, YES, 2.0);
    [[wv layer] renderInContext:UIGraphicsGetCurrentContext()];
    id img = UIGraphicsGetImageFromCurrentImageContext();
    UIGraphicsEndImageContext();
    if (!img) { _out.text = @"截圖失敗"; return; }
    NSData *png = UIImagePNGRepresentation((UIImage *)img);
    NSString *path = [self savePath:[NSString stringWithFormat:@"screenshot-%ld.png",
        (long)[[NSDate date] timeIntervalSince1970]]];
    [png writeToFile:path atomically:YES];
    _out.text = [@"截圖已存：" stringByAppendingString:path];
}
- (void)viewSource {
    [SBActiveTab().web evaluateJavaScript:
        @"document.documentElement.outerHTML.slice(0,20000)"
        completionHandler:^(id r, NSError *e) {
            self->_out.text = [NSString stringWithFormat:@"%@", r];
        }];
}
- (void)picker {
    NSString *js = @"(function(){if(window.__sbPick)return '已啟用:點頁面元素';"
        "window.__sbPick=1;document.addEventListener('click',function(e){"
        "if(!window.__sbPick)return;e.preventDefault();e.stopPropagation();"
        "var el=e.target;el.style.outline='2px solid red';"
        "var sel=el.tagName.toLowerCase()+(el.id?'#'+el.id:'')+"
        "(el.className&&typeof el.className==='string'?'.'+el.className.trim().split(/\\s+/).join('.'):'');"
        "var r=el.getBoundingClientRect();var cs=getComputedStyle(el);"
        "window.__sbPickResult=sel+' '+Math.round(r.width)+'x'+Math.round(r.height)"
        "+' font:'+cs.fontSize+' '+cs.fontFamily+' color:'+cs.color"
        "+'\\n'+el.outerHTML.slice(0,500);window.__sbPick=0},true);"
        "return '挑選器已啟用:回瀏覽器點元素,再回來按元素挑選器看結果'})()";
    [SBActiveTab().web evaluateJavaScript:js completionHandler:^(id r, NSError *e) {
        [SBActiveTab().web evaluateJavaScript:@"window.__sbPickResult||''"
            completionHandler:^(id r2, NSError *e2) {
                self->_out.text = [r2 length] ? [NSString stringWithFormat:@"%@", r2]
                    : [NSString stringWithFormat:@"%@", r];
            }];
    }];
}
- (void)savePDF {
    _out.text = @"iOS 版不支援存成 PDF（舊版 WebKit 引擎無此功能），請改用截圖存檔。";
}
- (void)clearSite {
    NSString *js = @"localStorage.clear();sessionStorage.clear();"
        "document.cookie.split(';').forEach(c=>{document.cookie=c.split('=')[0]+'=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/'});'done'";
    [SBActiveTab().web evaluateJavaScript:js completionHandler:^(id r, NSError *e) {
        self->_out.text = @"已清除本站 localStorage / sessionStorage / 可見 Cookie，並重新整理。";
        if (!SBActiveTab().isStartPage) [SBActiveTab().web reload];
    }];
}
- (void)toolbox {
    UIAlertController *a = [UIAlertController alertControllerWithTitle:@"工具箱"
        message:@"輸入文字後選轉換方式（本機完成）" preferredStyle:UIAlertControllerStyleAlert];
    [a addTextFieldWithConfigurationHandler:^(UITextField *f) { f.placeholder = @"文字"; }];
    NSArray *tools = [NSArray arrayWithObjects:
        [NSArray arrayWithObjects:@"JSON 格式化", @"JSON.stringify(JSON.parse(__T__),null,2)", nil],
        [NSArray arrayWithObjects:@"Base64 編碼", @"btoa(unescape(encodeURIComponent(__T__)))", nil],
        [NSArray arrayWithObjects:@"Base64 解碼", @"decodeURIComponent(escape(atob(__T__)))", nil],
        [NSArray arrayWithObjects:@"URL 編碼", @"encodeURIComponent(__T__)", nil],
        [NSArray arrayWithObjects:@"URL 解碼", @"decodeURIComponent(__T__)", nil],
        [NSArray arrayWithObjects:@"時間戳轉換", @"(()=>{const n=Number(__T__);const ms=Math.abs(n)<1e12?n*1000:n;const d=new Date(ms);return '秒:'+Math.floor(ms/1000)+'\\n本地:'+d.toLocaleString()+'\\nISO:'+d.toISOString()})()", nil],
        [NSArray arrayWithObjects:@"字數統計", @"(()=>{const s=__T__;return '字元:'+s.length+' 行:'+s.split('\\n').length})()", nil], nil];
    for (NSArray *t in tools) {
        [a addAction:[UIAlertAction actionWithTitle:[t objectAtIndex:0]
            style:UIAlertActionStyleDefault handler:^(UIAlertAction *x) {
                NSString *input = [[[a textFields] firstObject] text] ?: @"";
                NSString *js = [[t objectAtIndex:1]
                    stringByReplacingOccurrencesOfString:@"__T__"
                    withString:SBJSONStr(input)];
                [SBActiveTab().web evaluateJavaScript:
                    [NSString stringWithFormat:@"(()=>{try{return String(%@)}catch(e){return '✖ '+e}})()", js]
                    completionHandler:^(id r, NSError *e) {
                        self->_out.text = [NSString stringWithFormat:@"%@", r];
                    }];
            }]];
    }
    [a addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)showDownloads {
    SBDownloadsVC *vc = [[SBDownloadsVC alloc] init];
    vc.title = @"下載清單";
    [self.navigationController pushViewController:vc animated:YES];
}
@end

@implementation SBDownloadsVC
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    NSMutableArray *rows = [NSMutableArray array];
    for (NSDictionary *d in gDownloads) {
        NSMutableDictionary *r = [NSMutableDictionary dictionary];
        [r setObject:[d objectForKey:@"name"] ?: @"" forKey:@"title"];
        [r setObject:[NSString stringWithFormat:@"%@ · %@",
            [d objectForKey:@"state"] ?: @"", [d objectForKey:@"path"] ?: @""] forKey:@"sub"];
        [rows addObject:r];
    }
    [self setRows:rows target:self action:@selector(picked:)];
}
- (void)picked:(NSNumber *)idx { (void)idx; }
@end

// ---------------------------------------------------------------- 設定
@implementation SBSettingsVC
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    [self.navigationController setNavigationBarHidden:NO animated:animated];
}
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor systemBackgroundColor];
    UIScrollView *scroll = [[UIScrollView alloc] initWithFrame:self.view.bounds];
    scroll.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    scroll.tag = 99;
    [self.view addSubview:scroll];
    CGFloat w = self.view.bounds.size.width;
    CGFloat y = 12;
    // 用 tag 排版的簡單堆疊
    NSMutableArray *stack = [NSMutableArray array];
    [stack addObject:SBLabel(@"畫面配置（同 exe 版）", 15, YES)];
    _layoutSeg = [[UISegmentedControl alloc] initWithItems:
        [NSArray arrayWithObjects:@"單一", @"網格", @"左右", @"上下", nil]];
    NSString *lm = [gSettings objectForKey:@"layoutMode"] ?: @"grid";
    _layoutSeg.selectedSegmentIndex =
        [lm isEqualToString:@"single"] ? 0 : [lm isEqualToString:@"row"] ? 2 :
        [lm isEqualToString:@"column"] ? 3 : 1;
    [stack addObject:_layoutSeg];
    [stack addObject:SBLabel(@"配色（同 exe 版）", 15, YES)];
    _accentSeg = [[UISegmentedControl alloc] initWithItems:
        [NSArray arrayWithObjects:@"青綠", @"海洋", @"森林", @"玫瑰", @"琥珀", @"紫羅蘭", @"石墨", nil]];
    NSArray *accents = [NSArray arrayWithObjects:@"teal", @"ocean", @"forest",
        @"rose", @"amber", @"violet", @"graphite", nil];
    NSInteger ai2 = [accents indexOfObject:[gSettings objectForKey:@"accent"] ?: @"teal"];
    _accentSeg.selectedSegmentIndex = ai2 == NSNotFound ? 0 : ai2;
    [stack addObject:_accentSeg];
    [stack addObject:SBLabel(@"啟動時還原上次分頁", 15, YES)];
    _restoreS = [[UISwitch alloc] initWithFrame:CGRectMake(0, 0, 51, 31)];
    _restoreS.on = ![[gSettings objectForKey:@"noRestore"] boolValue];
    [stack addObject:_restoreS];
    [stack addObject:SBLabel(@"搜尋引擎（網址列也支援 @yt @g @wiki @gh 關鍵字）", 15, YES)];
    _engineSeg = [[UISegmentedControl alloc] initWithItems:
        [NSArray arrayWithObjects:@"Google", @"Bing", @"DuckDuckGo", @"Yahoo", nil]];
    NSString *e = [gSettings objectForKey:@"engine"];
    _engineSeg.selectedSegmentIndex =
        [e isEqualToString:@"bing"] ? 1 : [e isEqualToString:@"duckduckgo"] ? 2 :
        [e isEqualToString:@"yahoo"] ? 3 : 0;
    [stack addObject:_engineSeg];
    [stack addObject:SBLabel(@"追蹤器攔截（內建清單，重新開啟分頁生效）", 15, YES)];
    _blockS = [[UISwitch alloc] initWithFrame:CGRectMake(0, 0, 51, 31)];
    _blockS.on = [[gSettings objectForKey:@"blockTrackers"] boolValue];
    [stack addObject:_blockS];
    [stack addObject:SBLabel(@"首頁網址（留空 = Google）", 15, YES)];
    _homeF = SBField(@"https://…", NO);
    _homeF.text = [gSettings objectForKey:@"homepage"] ?: @"";
    [stack addObject:_homeF];
    [stack addObject:SBLabel(@"User-Agent（留空 = Safari 識別）", 15, YES)];
    _uaF = SBField(@"自訂 UA", NO);
    _uaF.text = [gSettings objectForKey:@"ua"] ?: @"";
    [stack addObject:_uaF];
    [stack addObject:SBLabel(@"AI 助手 API", 17, YES)];
    [stack addObject:SBLabel(@"端點 Base URL（到 /v1）", 14, NO)];
    _aiBaseF = SBField(@"https://api.openai.com/v1", NO);
    _aiBaseF.text = [gAI objectForKey:@"base"] ?: @"https://api.openai.com/v1";
    [stack addObject:_aiBaseF];
    [stack addObject:SBLabel(@"API Key", 14, NO)];
    _aiKeyF = SBField(@"sk-…", YES);
    _aiKeyF.text = [gAI objectForKey:@"key"] ?: @"";
    [stack addObject:_aiKeyF];
    [stack addObject:SBLabel(@"模型", 14, NO)];
    _aiModelF = SBField(@"gpt-4o-mini", NO);
    _aiModelF.text = [gAI objectForKey:@"model"] ?: @"gpt-4o-mini";
    [stack addObject:_aiModelF];
    [stack addObject:SBLabel(@"格式", 14, NO)];
    _aiProtoSeg = [[UISegmentedControl alloc] initWithItems:
        [NSArray arrayWithObjects:@"OpenAI 相容", @"Anthropic", nil]];
    _aiProtoSeg.selectedSegmentIndex =
        [[gAI objectForKey:@"proto"] isEqualToString:@"anthropic"] ? 1 : 0;
    [stack addObject:_aiProtoSeg];
    [stack addObject:SBLabel(@"AI 供應商預設（點了填入端點與模型）", 15, YES)];
    NSArray *providers = [NSArray arrayWithObjects:
        [NSArray arrayWithObjects:@"OpenAI", @"https://api.openai.com/v1", @"gpt-4o-mini", @"openai", nil],
        [NSArray arrayWithObjects:@"Anthropic", @"https://api.anthropic.com/v1", @"claude-sonnet-4-5", @"anthropic", nil],
        [NSArray arrayWithObjects:@"Gemini", @"https://generativelanguage.googleapis.com/v1beta/openai", @"gemini-2.5-flash", @"openai", nil],
        [NSArray arrayWithObjects:@"Grok", @"https://api.x.ai/v1", @"grok-4", @"openai", nil],
        [NSArray arrayWithObjects:@"Ollama 本地", @"http://127.0.0.1:11434/v1", @"llama3.1", @"openai", nil],
        [NSArray arrayWithObjects:@"LM Studio", @"http://127.0.0.1:1234/v1", @"local-model", @"openai", nil], nil];
    NSInteger pi = 0;
    for (NSArray *p in providers) {
        UIButton *b = SBButton([p objectAtIndex:0], self, @selector(providerTap:));
        b.tag = 500 + pi;
        b.backgroundColor = [UIColor secondarySystemBackgroundColor];
        [stack addObject:b];
        pi++;
    }
    [stack addObject:SBLabel(@"資料", 15, YES)];
    UIButton *clearBtn = SBButton(@"清除瀏覽資料（歷史＋本站儲存）", self, @selector(clearData));
    clearBtn.backgroundColor = [UIColor secondarySystemBackgroundColor];
    [stack addObject:clearBtn];
    UIButton *exportBtn = SBButton(@"匯出設定（JSON 存到 Downloads）", self, @selector(exportSettings));
    exportBtn.backgroundColor = [UIColor secondarySystemBackgroundColor];
    [stack addObject:exportBtn];
    UIButton *resetBtn = SBButton(@"全部還原成預設值", self, @selector(resetAll));
    [resetBtn setTitleColor:[UIColor systemGrayColor] forState:UIControlStateNormal];
    [stack addObject:resetBtn];
    [stack addObject:SBLabel(
        @"iOS 版無法正常運作而移除：.onion/Tor（iOS 16 無代理 API）、無頭模式、"
        "網路紀錄、裝置模擬、PDF 存檔、鍵盤快速鍵。桌面 exe 版功能完整保留。", 13, NO)];
    UIButton *save = SBPrimaryButton(@"儲存設定", self, @selector(saveSettings));
    [stack addObject:save];
    for (UIView *v in stack) {
        CGFloat h = [v isKindOfClass:[UISwitch class]] ? 34 :
            [v isKindOfClass:[UILabel class]] ? 44 : 40;
        v.frame = CGRectMake(16, y, [v isKindOfClass:[UISwitch class]] ? 60 : w - 32, h);
        [scroll addSubview:v];
        y += h + 8;
    }
    scroll.contentSize = CGSizeMake(w, y + 30);
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    for (UIView *v in [self.view subviews]) {
        if (v.tag == 99) {
            UIEdgeInsets ins = self.view.safeAreaInsets;
            CGRect b = self.view.bounds;
            v.frame = CGRectMake(ins.left, ins.top,
                b.size.width - ins.left - ins.right, b.size.height - ins.top - ins.bottom);
        }
    }
}
- (void)providerTap:(UIButton *)b {
    NSArray *providers = [NSArray arrayWithObjects:
        [NSArray arrayWithObjects:@"https://api.openai.com/v1", @"gpt-4o-mini", @0, nil],
        [NSArray arrayWithObjects:@"https://api.anthropic.com/v1", @"claude-sonnet-4-5", @1, nil],
        [NSArray arrayWithObjects:@"https://generativelanguage.googleapis.com/v1beta/openai", @"gemini-2.5-flash", @0, nil],
        [NSArray arrayWithObjects:@"https://api.x.ai/v1", @"grok-4", @0, nil],
        [NSArray arrayWithObjects:@"http://127.0.0.1:11434/v1", @"llama3.1", @0, nil],
        [NSArray arrayWithObjects:@"http://127.0.0.1:1234/v1", @"local-model", @0, nil], nil];
    NSArray *p = [providers objectAtIndex:b.tag - 500];
    _aiBaseF.text = [p objectAtIndex:0];
    _aiModelF.text = [p objectAtIndex:1];
    _aiProtoSeg.selectedSegmentIndex = [[p objectAtIndex:2] integerValue];
}
- (void)clearData {
    [gHistory removeAllObjects];
    SBSaveJSON(@"history.json", gHistory);
    [SBActiveTab().web evaluateJavaScript:
        @"localStorage.clear();sessionStorage.clear();'ok'" completionHandler:nil];
    [gBrowser note:@"已清除歷史與目前網站儲存（書籤保留）"];
}
- (void)exportSettings {
    NSMutableDictionary *all = [NSMutableDictionary dictionary];
    [all setObject:gSettings forKey:@"settings"];
    [all setObject:gScripts forKey:@"scripts"];
    [all setObject:gBookmarks forKey:@"bookmarks"];
    NSData *data = [NSJSONSerialization dataWithJSONObject:all options:1 error:nil];
    NSString *dir = [SBDataDir() stringByAppendingString:@"/Downloads"];
    [[NSFileManager defaultManager] createDirectoryAtPath:dir
        withIntermediateDirectories:YES attributes:nil error:nil];
    NSString *path = [dir stringByAppendingString:@"/solovbrowser-settings.json"];
    [data writeToFile:path atomically:YES];
    [gBrowser note:[@"已匯出：" stringByAppendingString:path]];
}
- (void)resetAll {
    [gSettings removeAllObjects];
    [gSettings setObject:@"google" forKey:@"engine"];
    SBSaveJSON(@"settings.json", gSettings);
    [gBrowser layoutWeb];
    [gBrowser refreshChrome];
    [gBrowser note:@"已還原預設值（書籤/腳本/歷史保留）"];
}
- (void)saveSettings {
    NSArray *layouts = [NSArray arrayWithObjects:@"single", @"grid", @"row", @"column", nil];
    [gSettings setObject:[layouts objectAtIndex:_layoutSeg.selectedSegmentIndex] forKey:@"layoutMode"];
    NSArray *accents = [NSArray arrayWithObjects:@"teal", @"ocean", @"forest",
        @"rose", @"amber", @"violet", @"graphite", nil];
    [gSettings setObject:[accents objectAtIndex:_accentSeg.selectedSegmentIndex] forKey:@"accent"];
    [gSettings setObject:[NSNumber numberWithBool:!_restoreS.on] forKey:@"noRestore"];
    NSArray *engines = [NSArray arrayWithObjects:@"google", @"bing", @"duckduckgo", @"yahoo", nil];
    [gSettings setObject:[engines objectAtIndex:_engineSeg.selectedSegmentIndex] forKey:@"engine"];
    [gSettings setObject:[NSNumber numberWithBool:_blockS.on] forKey:@"blockTrackers"];
    [gSettings setObject:SBTrim(_homeF.text) forKey:@"homepage"];
    [gSettings setObject:SBTrim(_uaF.text) forKey:@"ua"];
    SBSaveJSON(@"settings.json", gSettings);
    [gAI setObject:SBTrim(_aiBaseF.text) forKey:@"base"];
    [gAI setObject:SBTrim(_aiKeyF.text) forKey:@"key"];
    [gAI setObject:SBTrim(_aiModelF.text) forKey:@"model"];
    [gAI setObject:_aiProtoSeg.selectedSegmentIndex == 1 ? @"anthropic" : @"openai" forKey:@"proto"];
    SBSaveJSON(@"ai.json", gAI);
    [gBrowser layoutWeb];
    [gBrowser refreshChrome];
    [gBrowser note:@"設定已儲存（UA 與追蹤器攔截對新分頁生效）"];
}
@end

// ---------------------------------------------------------------- App
@interface SBAppDelegate : NSObject <UIApplicationDelegate> {
    UIWindow *_window;
}
@property (nonatomic, strong) UIWindow *window;
@end
@interface SBSceneDelegate : NSObject <UIWindowSceneDelegate> {
    UIWindow *_window;
}
@property (nonatomic, strong) UIWindow *window;
- (void)scene:(id)scene willConnectToSession:(id)session options:(id)options;
@end

static void SBLoadState(void) {
    gTabs = [NSMutableArray array];
    gClosed = [NSMutableArray array];
    gBookmarks = [NSMutableArray arrayWithArray:SBLoadJSON(@"bookmarks.json", [NSArray array])];
    gHistory = [NSMutableArray arrayWithArray:SBLoadJSON(@"history.json", [NSArray array])];
    gScripts = [NSMutableArray arrayWithArray:SBLoadJSON(@"scripts.json", [NSArray array])];
    gConsole = [NSMutableArray array];
    gDownloads = [NSMutableArray array];
    id s = SBLoadJSON(@"settings.json", nil);
    gSettings = [NSMutableDictionary dictionaryWithDictionary:
        [s isKindOfClass:[NSDictionary class]] ? s : [NSDictionary dictionary]];
    if (![gSettings objectForKey:@"engine"]) [gSettings setObject:@"google" forKey:@"engine"];
    id ai = SBLoadJSON(@"ai.json", nil);
    gAI = [NSMutableDictionary dictionaryWithDictionary:
        [ai isKindOfClass:[NSDictionary class]] ? ai : [NSDictionary dictionary]];
    if (![gAI objectForKey:@"base"]) [gAI setObject:@"https://api.openai.com/v1" forKey:@"base"];
    if (![gAI objectForKey:@"model"]) [gAI setObject:@"gpt-4o-mini" forKey:@"model"];
}

@implementation SBSceneDelegate
@synthesize window = _window;
- (void)scene:(id)scene willConnectToSession:(id)session options:(id)options {
    SBFileLog("scene willConnect");
    SBLoadState();
    _window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    SBBrowserVC *root = [[SBBrowserVC alloc] init];
    UINavigationController *nav = [[UINavigationController alloc] initWithRootViewController:root];
    nav.navigationBarHidden = YES;
    [[nav navigationBar] setTintColor:SBAccent()];
    _window.rootViewController = nav;
    [_window makeKeyAndVisible];
    SBFileLog("scene done");
}
@end

@implementation SBAppDelegate
@synthesize window = _window;
- (BOOL)application:(id)app didFinishLaunchingWithOptions:(NSDictionary *)options {
    SBFileLog("didFinishLaunching");
    return YES;
}
@end

int setenv(const char *name, const char *value, int overwrite);
int main(int argc, char **argv) {
    setenv("HOME", "/var/mobile", 1);
    SBInstallCrashLog();
    SBFileLog("main");
    return UIApplicationMain(argc, argv, nil, @"SBAppDelegate");
}
