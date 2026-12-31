// SolovAiAuto 1.0.3 — rebuilt as plain arm64 (A11 / iPhone 8 Plus compatible).
// Original 1.0.2 binary was arm64e-only and carried no entitlements, so it
// could not launch on the rootless iPhone 8 Plus (iOS 16.7.16).
// Minimal self-declared interfaces are used so this builds with clang +
// ld64.lld against stub .tbd files, without an Apple SDK.

typedef struct objc_class *Class;
typedef struct objc_object { Class isa; } *id;
typedef struct objc_selector *SEL;
typedef signed char BOOL;
typedef long NSInteger;
typedef unsigned long NSUInteger;
typedef double CGFloat;
#define YES ((BOOL)1)
#define NO ((BOOL)0)
#define nil ((id)0)
#define NULL ((void *)0)

typedef struct { CGFloat x, y; } CGPoint;
typedef struct { CGFloat width, height; } CGSize;
typedef struct { CGPoint origin; CGSize size; } CGRect;
static inline CGRect CGRectMake(CGFloat x, CGFloat y, CGFloat w, CGFloat h) {
    CGRect r; r.origin.x = x; r.origin.y = y; r.size.width = w; r.size.height = h; return r;
}

@class NSString, NSArray, NSDictionary, NSError, NSURL, NSData, NSNumber;
@class UIView, UIViewController, UIColor, UIFont, UILabel, UIButton, UITextField;
@class UIWindow, UIWindowScene, UINavigationController, UIBarButtonItem, UIAlertAction;
@class NSSet;
@class NSLayoutAnchor, NSLayoutXAxisAnchor, NSLayoutYAxisAnchor, NSLayoutDimension;
@class UILayoutGuide, CALayer, WKWebView, WKWebViewConfiguration, WKUserContentController;
@class NSURLSessionDataTask, NSMutableURLRequest, NSUserDefaults;

__attribute__((objc_root_class))
@interface NSObject { Class isa; }
+ (id)alloc;
+ (id)new;
- (id)init;
- (id)retain;
- (void)release;
- (id)autorelease;
- (Class)class;
- (BOOL)isKindOfClass:(Class)aClass;
- (BOOL)respondsToSelector:(SEL)aSelector;
@end

@interface NSString : NSObject
+ (id)stringWithFormat:(NSString *)format, ...;
- (NSUInteger)length;
- (BOOL)isEqualToString:(NSString *)other;
- (BOOL)hasSuffix:(NSString *)suffix;
- (BOOL)hasPrefix:(NSString *)prefix;
- (NSString *)substringFromIndex:(NSUInteger)index;
- (BOOL)containsString:(NSString *)str;
- (NSString *)lowercaseString;
- (NSString *)substringToIndex:(NSUInteger)to;
- (NSString *)stringByAppendingString:(NSString *)str;
- (NSString *)stringByTrimmingCharactersInSet:(id)set;
- (NSData *)dataUsingEncoding:(NSUInteger)encoding;
- (BOOL)writeToFile:(NSString *)path atomically:(BOOL)flag encoding:(NSUInteger)enc error:(id *)err;
- (id)initWithData:(NSData *)data encoding:(NSUInteger)encoding;
- (const char *)UTF8String;
- (double)doubleValue;
- (NSArray *)componentsSeparatedByString:(NSString *)sep;
- (unsigned short)characterAtIndex:(NSUInteger)index;
- (NSString *)stringByAddingPercentEncodingWithAllowedCharacters:(id)set;
+ (id)stringWithContentsOfFile:(NSString *)path encoding:(NSUInteger)enc error:(id *)err;
@end
@interface NSMutableString : NSString
+ (id)string;
- (void)appendString:(NSString *)str;
- (void)appendFormat:(NSString *)format, ...;
@end
@interface NSCharacterSet : NSObject
+ (id)whitespaceAndNewlineCharacterSet;
+ (id)URLQueryAllowedCharacterSet;
@end

@interface NSArray : NSObject
+ (id)arrayWithObjects:(const id *)objects count:(NSUInteger)cnt;
- (NSUInteger)count;
- (id)objectAtIndex:(NSUInteger)index;
- (id)firstObject;
- (id)lastObject;
@end
@interface NSDictionary : NSObject
+ (id)dictionaryWithObjects:(const id *)objects forKeys:(const id *)keys count:(NSUInteger)cnt;
- (id)objectForKey:(id)key;
- (id)objectForKeyedSubscript:(id)key;
@end
@interface NSMutableArray : NSArray
+ (id)array;
- (void)addObject:(id)obj;
- (void)removeAllObjects;
- (void)removeObjectAtIndex:(NSUInteger)index;
@end
@interface NSMutableDictionary : NSDictionary
+ (id)dictionary;
- (void)setObject:(id)obj forKey:(id)key;
- (void)setObject:(id)obj forKeyedSubscript:(id)key;
@end
@interface NSNumber : NSObject
+ (id)numberWithBool:(BOOL)value;
+ (id)numberWithDouble:(double)value;
@end
@interface NSData : NSObject
- (id)initWithData:(NSData *)data;
- (NSUInteger)length;
@end
@interface NSError : NSObject
- (NSString *)localizedDescription;
- (NSDictionary *)userInfo;
@end
@interface NSURL : NSObject
+ (id)URLWithString:(NSString *)str;
@end
@interface NSURLRequest : NSObject
@end
@interface NSMutableURLRequest : NSURLRequest
+ (id)requestWithURL:(NSURL *)url;
- (void)setHTTPMethod:(NSString *)method;
- (void)setValue:(NSString *)value forHTTPHeaderField:(NSString *)field;
- (void)setHTTPBody:(NSData *)body;
- (void)setTimeoutInterval:(double)interval;
@end
@interface NSURLResponse : NSObject
@end
@interface NSHTTPURLResponse : NSURLResponse
- (NSInteger)statusCode;
@end
@interface NSURLSessionDataTask : NSObject
- (void)resume;
@end
@interface NSURLSession : NSObject
+ (id)sharedSession;
- (NSURLSessionDataTask *)dataTaskWithRequest:(NSURLRequest *)request
                            completionHandler:(void (^)(NSData *, NSURLResponse *, NSError *))handler;
@end
@interface NSJSONSerialization : NSObject
+ (NSData *)dataWithJSONObject:(id)obj options:(NSUInteger)opt error:(NSError **)error;
+ (id)JSONObjectWithData:(NSData *)data options:(NSUInteger)opt error:(NSError **)error;
@end
@interface NSUserDefaults : NSObject
+ (id)standardUserDefaults;
- (NSString *)stringForKey:(NSString *)key;
- (void)setObject:(id)value forKey:(NSString *)key;
- (BOOL)synchronize;
@end
void NSLog(NSString *format, ...);
NSString *NSStringFromClass(Class aClass);

// libdispatch (main queue only)
typedef struct dispatch_queue_s *dispatch_queue_t;
extern struct dispatch_queue_s _dispatch_main_q;
void dispatch_async(dispatch_queue_t queue, void (^block)(void));

// Security framework (Keychain)
typedef const void *CFTypeRef;
typedef const struct __CFString *CFStringRef;
typedef const struct __CFDictionary *CFDictionaryRef;
typedef int OSStatus;
extern const CFStringRef kSecClass;
extern const CFStringRef kSecClassGenericPassword;
extern const CFStringRef kSecAttrService;
extern const CFStringRef kSecAttrAccount;
extern const CFStringRef kSecValueData;
extern const CFStringRef kSecReturnData;
extern const CFStringRef kSecMatchLimit;
extern const CFStringRef kSecMatchLimitOne;
OSStatus SecItemAdd(CFDictionaryRef attributes, CFTypeRef *result);
OSStatus SecItemCopyMatching(CFDictionaryRef query, CFTypeRef *result);
OSStatus SecItemUpdate(CFDictionaryRef query, CFDictionaryRef attributesToUpdate);
OSStatus SecItemDelete(CFDictionaryRef query);

// UIKit
enum { UIControlStateNormal = 0 };
enum { UIControlEventTouchUpInside = 1 << 6 };
enum { UIButtonTypeSystem = 1 };
enum { NSTextAlignmentLeft = 0, NSTextAlignmentCenter = 1 };
enum { UIAlertControllerStyleAlert = 1 };
enum { UIAlertActionStyleDefault = 0, UIAlertActionStyleCancel = 1, UIAlertActionStyleDestructive = 2 };
enum { UIBarButtonItemStylePlain = 0 };
enum { UITextBorderStyleRoundedRect = 3 };
enum { UILayoutConstraintAxisVertical = 1 };
enum { UIKeyboardTypeURL = 3 };
enum { UITextAutocapitalizationTypeNone = 0 };
enum { UITextAutocorrectionTypeNo = 1 };
enum { NSUTF8StringEncoding = 4 };

@interface CALayer : NSObject
@property (nonatomic) CGFloat cornerRadius;
@end
@interface NSLayoutConstraint : NSObject
+ (void)activateConstraints:(NSArray *)constraints;
@property (nonatomic) BOOL active;
- (void)setActive:(BOOL)active;
@end
@interface NSLayoutAnchor : NSObject
- (NSLayoutConstraint *)constraintEqualToAnchor:(NSLayoutAnchor *)anchor;
- (NSLayoutConstraint *)constraintEqualToAnchor:(NSLayoutAnchor *)anchor constant:(CGFloat)c;
@end
@interface NSLayoutXAxisAnchor : NSLayoutAnchor
@end
@interface NSLayoutYAxisAnchor : NSLayoutAnchor
@end
@interface NSLayoutDimension : NSLayoutAnchor
- (NSLayoutConstraint *)constraintEqualToConstant:(CGFloat)c;
@end
@interface UILayoutGuide : NSObject
@property (nonatomic, readonly) NSLayoutXAxisAnchor *leadingAnchor;
@property (nonatomic, readonly) NSLayoutXAxisAnchor *trailingAnchor;
@property (nonatomic, readonly) NSLayoutYAxisAnchor *topAnchor;
@property (nonatomic, readonly) NSLayoutYAxisAnchor *bottomAnchor;
@end
@interface UIColor : NSObject
+ (UIColor *)systemBackgroundColor;
+ (UIColor *)secondarySystemBackgroundColor;
+ (UIColor *)labelColor;
+ (UIColor *)secondaryLabelColor;
+ (UIColor *)systemBlueColor;
+ (UIColor *)whiteColor;
@end
@interface UIFont : NSObject
+ (UIFont *)boldSystemFontOfSize:(CGFloat)size;
+ (UIFont *)systemFontOfSize:(CGFloat)size;
@end
@interface UIResponder : NSObject
@end
enum { UIViewAutoresizingFlexibleWidth = 2, UIViewAutoresizingFlexibleHeight = 16 };
@interface UIView : UIResponder
- (id)initWithFrame:(CGRect)frame;
@property (nonatomic) CGRect frame;
@property (nonatomic, strong) UIColor *backgroundColor;
@property (nonatomic) BOOL translatesAutoresizingMaskIntoConstraints;
@property (nonatomic) NSUInteger autoresizingMask;
@property (nonatomic, readonly) CGRect bounds;
@property (nonatomic, readonly) CALayer *layer;
@property (nonatomic, readonly) UILayoutGuide *safeAreaLayoutGuide;
@property (nonatomic, readonly) NSLayoutXAxisAnchor *leadingAnchor;
@property (nonatomic, readonly) NSLayoutXAxisAnchor *trailingAnchor;
@property (nonatomic, readonly) NSLayoutYAxisAnchor *topAnchor;
@property (nonatomic, readonly) NSLayoutYAxisAnchor *bottomAnchor;
@property (nonatomic, readonly) NSLayoutDimension *heightAnchor;
- (void)addSubview:(UIView *)view;
@end
@interface UILabel : UIView
@property (nonatomic, copy) NSString *text;
@property (nonatomic, strong) UIFont *font;
@property (nonatomic, strong) UIColor *textColor;
@property (nonatomic) NSInteger numberOfLines;
@property (nonatomic) NSInteger textAlignment;
@end
@interface UIButton : UIView
+ (id)buttonWithType:(NSInteger)buttonType;
- (void)setTitle:(NSString *)title forState:(NSUInteger)state;
- (void)setTitleColor:(UIColor *)color forState:(NSUInteger)state;
- (void)addTarget:(id)target action:(SEL)action forControlEvents:(NSUInteger)events;
@end
@interface UITextField : UIView
@property (nonatomic, copy) NSString *text;
@property (nonatomic, copy) NSString *placeholder;
@property (nonatomic) BOOL secureTextEntry;
@property (nonatomic) NSInteger borderStyle;
@property (nonatomic) NSInteger keyboardType;
@property (nonatomic) NSInteger autocapitalizationType;
@property (nonatomic) NSInteger autocorrectionType;
@end
@interface UITextView : UIView
@property (nonatomic, copy) NSString *text;
@property (nonatomic, strong) UIFont *font;
@property (nonatomic, strong) UIColor *textColor;
@property (nonatomic) BOOL editable;
@end
@interface UIStackView : UIView
@property (nonatomic) NSInteger axis;
@property (nonatomic) NSInteger alignment;
@property (nonatomic) CGFloat spacing;
- (void)addArrangedSubview:(UIView *)view;
@end
@interface UIScreen : NSObject
+ (UIScreen *)mainScreen;
@property (nonatomic, readonly) CGRect bounds;
@end
@interface UIWindow : UIView
- (id)initWithWindowScene:(UIWindowScene *)windowScene;
@property (nonatomic, strong) UIViewController *rootViewController;
- (void)makeKeyAndVisible;
@end
@interface UINavigationItem : NSObject
@property (nonatomic, strong) UIBarButtonItem *rightBarButtonItem;
@property (nonatomic, strong) UIBarButtonItem *leftBarButtonItem;
@end
@interface UIBarButtonItem : NSObject
- (id)initWithTitle:(NSString *)title style:(NSInteger)style target:(id)target action:(SEL)action;
@end
@interface UIViewController : UIResponder
@property (nonatomic, strong) UIView *view;
@property (nonatomic, copy) NSString *title;
@property (nonatomic, readonly) UINavigationController *navigationController;
@property (nonatomic, readonly) UINavigationItem *navigationItem;
@property (nonatomic, readonly) UIViewController *presentedViewController;
- (void)viewDidLoad;
- (void)presentViewController:(UIViewController *)vc animated:(BOOL)flag completion:(void (^)(void))completion;
- (void)dismissViewControllerAnimated:(BOOL)flag completion:(void (^)(void))completion;
@end
@interface UINavigationController : UIViewController
- (id)initWithRootViewController:(UIViewController *)root;
- (void)pushViewController:(UIViewController *)vc animated:(BOOL)animated;
@property (nonatomic, readonly) UIViewController *topViewController;
@end
@interface UIAlertAction : NSObject
+ (id)actionWithTitle:(NSString *)title style:(NSInteger)style handler:(void (^)(UIAlertAction *))handler;
@end
@interface UIAlertController : UIViewController
+ (id)alertControllerWithTitle:(NSString *)title message:(NSString *)message preferredStyle:(NSInteger)style;
- (void)addAction:(UIAlertAction *)action;
@end
@protocol UIWindowSceneDelegate
@end
@protocol UIApplicationDelegate
@optional
- (BOOL)application:(id)app didFinishLaunchingWithOptions:(NSDictionary *)options;
- (BOOL)application:(id)app openURL:(NSURL *)url options:(NSDictionary *)options;
@end
@interface UIApplication : UIResponder
+ (UIApplication *)sharedApplication;
@property (nonatomic, readonly) UIWindow *keyWindow;
- (void)openURL:(NSURL *)url options:(NSDictionary *)options completionHandler:(void (^)(BOOL success))handler;
@end
@interface UIPasteboard : NSObject
+ (UIPasteboard *)generalPasteboard;
@property (nonatomic, strong) NSString *string;
@end
int UIApplicationMain(int argc, char **argv, NSString *principal, NSString *delegate);

// WebKit
@class WKScriptMessage;
@protocol WKScriptMessageHandler
- (void)userContentController:(WKUserContentController *)ucc didReceiveScriptMessage:(WKScriptMessage *)message;
@end
@interface WKScriptMessage : NSObject
@property (nonatomic, readonly) NSString *name;
@property (nonatomic, readonly) id body;
@end
@interface WKUserContentController : NSObject
- (void)addScriptMessageHandler:(id<WKScriptMessageHandler>)handler name:(NSString *)name;
- (void)removeScriptMessageHandlerForName:(NSString *)name;
@end
@interface WKWebViewConfiguration : NSObject
@property (nonatomic, readonly) WKUserContentController *userContentController;
@end
@interface WKWebView : UIView
@property (nonatomic, readonly) WKWebViewConfiguration *configuration;
- (id)initWithFrame:(CGRect)frame configuration:(WKWebViewConfiguration *)config;
- (void)loadHTMLString:(NSString *)string baseURL:(NSURL *)baseURL;
@end

// ---- launch diagnostics ---------------------------------------------------
// Breadcrumbs to /var/mobile/SolovBrowser.log so icon-launch failures can be
// pinpointed (terminal launch works, SpringBoard launch may not).
typedef struct __sFILE FILE;
FILE *fopen(const char *path, const char *mode);
int fprintf(FILE *stream, const char *format, ...);
int fclose(FILE *stream);
long time(long *t);
int getpid(void);
static void SBFileLog(const char *stage) {
    FILE *f = fopen("/var/mobile/SolovBrowser.log", "a");
    if (f) { fprintf(f, "%ld pid=%d %s\n", time(NULL), getpid(), stage); fclose(f); }
}
typedef void (*SBSignalHandler)(int);
SBSignalHandler signal(int sig, SBSignalHandler handler);
void _exit(int status);
static void SBSignalLog(int sig) {
    FILE *f = fopen("/var/mobile/SolovBrowser.log", "a");
    if (f) { fprintf(f, "SIGNAL %d\n", sig); fclose(f); }
    _exit(128 + sig);
}
@interface NSException : NSObject
@property (nonatomic, readonly) NSString *name;
@property (nonatomic, readonly) NSString *reason;
@end
typedef void (*SBExceptionHandler)(NSException *exception);
void NSSetUncaughtExceptionHandler(SBExceptionHandler handler);
static void SBExceptionLog(NSException *exception) {
    FILE *f = fopen("/var/mobile/SolovBrowser.log", "a");
    if (f) {
        fprintf(f, "EXCEPTION %s: %s\n",
            [[exception name] UTF8String] ?: "?",
            [[exception reason] UTF8String] ?: "?");
        fclose(f);
    }
}
static void SBInstallCrashLog(void) {
    NSSetUncaughtExceptionHandler(SBExceptionLog);
    signal(11, SBSignalLog); // SIGSEGV
    signal(10, SBSignalLog); // SIGBUS
    signal(6, SBSignalLog);  // SIGABRT
    signal(4, SBSignalLog);  // SIGILL
}

// ---- LaunchServices (private, for opening other apps) -------------------
@interface NSFileManager : NSObject
+ (NSFileManager *)defaultManager;
- (BOOL)createDirectoryAtPath:(NSString *)path withIntermediateDirectories:(BOOL)flag
                   attributes:(id)attrs error:(id *)err;
@end
@interface LSApplicationProxy : NSObject
@property (nonatomic, readonly) NSString *localizedName;
@property (nonatomic, readonly) NSString *bundleIdentifier;
@property (nonatomic, readonly) NSString *applicationType;
@end
@interface LSApplicationWorkspace : NSObject
+ (LSApplicationWorkspace *)sharedWorkspace;
- (NSArray *)allApplications;
- (BOOL)openApplicationWithBundleID:(NSString *)bundleID;
@end


// ---- SolovBrowser iOS extensions -----------------------------------------
@class WKNavigation, WKNavigationAction, WKNavigationResponse, WKFrameInfo;
@class WKContentRuleList, WKContentRuleListStore, WKFindConfiguration, WKFindResult;
@class WKDownload, UISwitch, UISegmentedControl, UIScrollView, UIActivityIndicatorView;
@class NSBundle, NSDate, NSRegularExpression;

typedef struct { NSUInteger location; NSUInteger length; } NSRange;
static inline NSRange NSMakeRange(NSUInteger loc, NSUInteger len) { NSRange r; r.location = loc; r.length = len; return r; }
enum { NSNotFound = 9223372036854775807UL };

@interface NSString (SBExtra)
- (NSRange)rangeOfString:(NSString *)s;
- (NSString *)stringByReplacingOccurrencesOfString:(NSString *)target withString:(NSString *)replacement;
- (NSString *)substringWithRange:(NSRange)range;
+ (id)stringWithUTF8String:(const char *)s;
- (NSInteger)integerValue;
- (BOOL)boolValue;
@end
@interface NSArray (SBExtra)
- (NSString *)componentsJoinedByString:(NSString *)sep;
- (BOOL)containsObject:(id)obj;
@end
@interface NSMutableArray (SBExtra)
- (void)removeObjectAtIndex:(NSUInteger)idx;
- (void)insertObject:(id)obj atIndex:(NSUInteger)idx;
@end
@interface NSDictionary (SBExtra)
- (NSArray *)allKeys;
@end
@interface NSNumber (SBExtra)
+ (id)numberWithInteger:(NSInteger)v;
+ (id)numberWithUnsignedLong:(NSUInteger)v;
- (NSInteger)integerValue;
- (BOOL)boolValue;
- (double)doubleValue;
@end
@interface NSData (SBExtra)
+ (id)dataWithContentsOfFile:(NSString *)path;
- (BOOL)writeToFile:(NSString *)path atomically:(BOOL)flag;
@end
@interface NSURL (SBExtra)
- (NSString *)absoluteString;
- (NSString *)host;
- (NSString *)scheme;
- (NSString *)path;
+ (id)fileURLWithPath:(NSString *)path;
@end
@interface NSURLRequest (SBExtra)
- (NSURL *)URL;
@end
@interface NSDate : NSObject
+ (id)date;
- (double)timeIntervalSince1970;
@end
@interface NSBundle : NSObject
+ (NSBundle *)mainBundle;
- (NSString *)pathForResource:(NSString *)name ofType:(NSString *)ext;
- (NSString *)bundlePath;
@end
@interface NSFileManager (SBExtra)
- (BOOL)fileExistsAtPath:(NSString *)path;
- (NSArray *)contentsOfDirectoryAtPath:(NSString *)path error:(id *)err;
- (BOOL)removeItemAtPath:(NSString *)path error:(id *)err;
- (BOOL)moveItemAtPath:(NSString *)src toPath:(NSString *)dst error:(id *)err;
@end
@interface NSRegularExpression : NSObject
+ (id)regularExpressionWithPattern:(NSString *)pattern options:(NSUInteger)opts error:(id *)err;
- (NSUInteger)numberOfMatchesInString:(NSString *)str options:(NSUInteger)opts range:(NSRange)range;
@end

@interface UIView (SBExtra)
@property (nonatomic) BOOL hidden;
@property (nonatomic) CGFloat alpha;
- (void)removeFromSuperview;
- (void)bringSubviewToFront:(UIView *)view;
- (NSArray *)subviews;
- (UIView *)superview;
- (void)setNeedsLayout;
@end
@interface UILabel (SBExtra)
@end
@interface UIButton (SBExtra)
- (void)setTitleColor:(UIColor *)color forState:(NSUInteger)state;
- (UILabel *)titleLabel;
@end
@interface UITextField (SBExtra)
- (BOOL)becomeFirstResponder;
- (BOOL)resignFirstResponder;
@property (nonatomic, strong) id delegate;
@property (nonatomic) NSInteger returnKeyType;
@end
@interface UITextView (SBExtra)
@property (nonatomic) BOOL editable;
- (BOOL)becomeFirstResponder;
- (BOOL)resignFirstResponder;
@end
@interface UIScrollView : UIView
@property (nonatomic) CGSize contentSize;
@end
@interface UISwitch : UIView
@property (nonatomic) BOOL on;
- (void)addTarget:(id)target action:(SEL)action forControlEvents:(NSUInteger)events;
@end
enum { UIControlEventValueChanged = 1 << 12 };
@interface UISegmentedControl : UIView
- (id)initWithItems:(NSArray *)items;
@property (nonatomic) NSInteger selectedSegmentIndex;
- (void)addTarget:(id)target action:(SEL)action forControlEvents:(NSUInteger)events;
@end
@interface UIActivityIndicatorView : UIView
- (void)startAnimating;
- (void)stopAnimating;
@property (nonatomic) BOOL hidesWhenStopped;
@end
@interface UIViewController (SBExtra)
- (void)viewDidLayoutSubviews;
- (void)viewWillAppear:(BOOL)animated;
@property (nonatomic, readonly) UIViewController *parentViewController;
@end
@interface UINavigationController (SBExtra)
- (UIViewController *)popViewControllerAnimated:(BOOL)animated;
@property (nonatomic) BOOL navigationBarHidden;
@end
@interface UIAlertController (SBExtra)
- (void)addTextFieldWithConfigurationHandler:(void (^)(UITextField *))handler;
- (NSArray *)textFields;
@end
enum { UIAlertControllerStyleActionSheet = 0 };
enum { UIReturnKeyGo = 2, UIReturnKeySearch = 7, UIReturnKeyDone = 9 };

// WebKit extensions
@protocol WKNavigationDelegate
@optional
- (void)webView:(WKWebView *)wv didStartProvisionalNavigation:(WKNavigation *)nav;
- (void)webView:(WKWebView *)wv didCommitNavigation:(WKNavigation *)nav;
- (void)webView:(WKWebView *)wv didFinishNavigation:(WKNavigation *)nav;
- (void)webView:(WKWebView *)wv didFailNavigation:(WKNavigation *)nav withError:(NSError *)err;
- (void)webView:(WKWebView *)wv didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)err;
- (void)webView:(WKWebView *)wv decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(NSInteger))handler;
- (void)webView:(WKWebView *)wv decidePolicyForNavigationResponse:(WKNavigationResponse *)resp
    decisionHandler:(void (^)(NSInteger))handler;
- (void)webView:(WKWebView *)wv navigationAction:(WKNavigationAction *)action didBecomeDownload:(WKDownload *)dl;
- (void)webView:(WKWebView *)wv navigationResponse:(WKNavigationResponse *)resp didBecomeDownload:(WKDownload *)dl;
@end
@protocol WKUIDelegate
@optional
- (WKWebView *)webView:(WKWebView *)wv createWebViewWithConfiguration:(WKWebViewConfiguration *)config
    forNavigationAction:(WKNavigationAction *)action windowFeatures:(id)features;
- (void)webView:(WKWebView *)wv runJavaScriptAlertPanelWithMessage:(NSString *)msg
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(void))handler;
- (void)webView:(WKWebView *)wv runJavaScriptConfirmPanelWithMessage:(NSString *)msg
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))handler;
- (void)webView:(WKWebView *)wv runJavaScriptTextInputPanelWithPrompt:(NSString *)prompt
    defaultText:(NSString *)def initiatedByFrame:(WKFrameInfo *)frame
    completionHandler:(void (^)(NSString *))handler;
@end
@protocol WKDownloadDelegate
@optional
- (void)download:(WKDownload *)dl decideDestinationUsingResponse:(NSURLResponse *)resp
    suggestedFilename:(NSString *)name completionHandler:(void (^)(NSURL *))handler;
- (void)downloadDidFinish:(WKDownload *)dl;
- (void)download:(WKDownload *)dl didFailWithError:(NSError *)err resumeData:(NSData *)data;
@end
@interface WKFrameInfo : NSObject
@property (nonatomic, readonly) BOOL isMainFrame;
@property (nonatomic, readonly) NSURLRequest *request;
@end
@interface WKNavigationAction : NSObject
@property (nonatomic, readonly) NSURLRequest *request;
@property (nonatomic, readonly) WKFrameInfo *targetFrame;
@property (nonatomic, readonly) NSInteger navigationType;
@end
@interface WKNavigationResponse : NSObject
@property (nonatomic, readonly) NSURLResponse *response;
@property (nonatomic, readonly) BOOL canShowMIMEType;
@property (nonatomic, readonly) WKFrameInfo *targetFrame;
@end
@interface WKDownload : NSObject
@property (nonatomic, strong) id delegate;
- (void)cancel:(void (^)(NSData *))handler;
@end
@interface WKUserScript : NSObject
- (id)initWithSource:(NSString *)source injectionTime:(NSInteger)time forMainFrameOnly:(BOOL)mainOnly;
@end
enum { WKUserScriptInjectionTimeAtDocumentStart = 0, WKUserScriptInjectionTimeAtDocumentEnd = 1 };
@interface WKUserContentController (SBExtra)
- (void)addUserScript:(WKUserScript *)script;
- (void)removeAllUserScripts;
- (void)addContentRuleList:(WKContentRuleList *)list;
- (void)removeAllContentRuleLists;
@end
@interface WKContentRuleListStore : NSObject
+ (WKContentRuleListStore *)defaultStore;
- (void)compileContentRuleListForIdentifier:(NSString *)ident
    encodedContentRuleList:(NSString *)encoded
    completionHandler:(void (^)(WKContentRuleList *, NSError *))handler;
@end
@interface WKFindConfiguration : NSObject
@property (nonatomic) BOOL backwards;
@property (nonatomic) BOOL caseSensitive;
@property (nonatomic) BOOL wraps;
@end
@interface WKFindResult : NSObject
@property (nonatomic, readonly) BOOL matchFound;
@end
@interface WKWebView (SBExtra)
@property (nonatomic, strong) id navigationDelegate;
@property (nonatomic, strong) id UIDelegate;
@property (nonatomic, copy) NSString *customUserAgent;
@property (nonatomic, readonly) NSURL *URL;
@property (nonatomic, readonly) NSString *title;
@property (nonatomic, readonly) BOOL loading;
@property (nonatomic, readonly) double estimatedProgress;
@property (nonatomic, readonly) BOOL canGoBack;
@property (nonatomic, readonly) BOOL canGoForward;
- (id)loadRequest:(NSURLRequest *)request;
- (void)goBack;
- (void)goForward;
- (void)reload;
- (void)stopLoading;
- (void)evaluateJavaScript:(NSString *)js completionHandler:(void (^)(id, NSError *))handler;
- (void)findString:(NSString *)str withConfiguration:(WKFindConfiguration *)cfg
    completionHandler:(void (^)(WKFindResult *))handler;
- (void)takeSnapshotWithConfiguration:(id)cfg completionHandler:(void (^)(id, NSError *))handler;
- (void)createPDFWithConfiguration:(id)cfg completionHandler:(void (^)(NSData *, NSError *))handler;
@end
@interface UIImage : NSObject
- (NSData *)PNGRepresentation;
@end
NSData *UIImagePNGRepresentation(UIImage *image);
@interface UIColor (SBExtra)
+ (UIColor *)systemTealColor;
+ (UIColor *)systemGrayColor;
+ (UIColor *)separatorColor;
+ (UIColor *)tertiarySystemBackgroundColor;
@end
@interface NSObject (SBExtra)
- (id)performSelector:(SEL)sel withObject:(id)obj;
- (void)performSelector:(SEL)sel withObject:(id)obj afterDelay:(double)delay;
@end
@interface UIView (SBExtra2)
@property (nonatomic) NSInteger tag;
- (BOOL)isFirstResponder;
@end
@interface NSArray (SBExtra2)
- (NSArray *)subarrayWithRange:(NSRange)range;
@end
@interface NSMutableArray (SBExtra2)
- (void)replaceObjectAtIndex:(NSUInteger)idx withObject:(id)obj;
@end
SEL NSSelectorFromString(NSString *s);
@interface WKWebView (SBExtra2)
@property (nonatomic) BOOL allowsBackForwardNavigationGestures;
@end
@protocol UITextFieldDelegate
@optional
- (BOOL)textFieldShouldReturn:(UITextField *)field;
@end
typedef struct {
    unsigned long state;
    __unsafe_unretained id *itemsPtr;
    unsigned long *mutationsPtr;
    unsigned long extra[5];
} NSFastEnumerationState;
@interface NSArray (SBEnum)
- (NSUInteger)countByEnumeratingWithState:(NSFastEnumerationState *)state
    objects:(id *)buffer count:(NSUInteger)len;
@end
static inline CGSize CGSizeMake(CGFloat w, CGFloat h) { CGSize s; s.width = w; s.height = h; return s; }
@interface NSArray (SBExtra3)
+ (id)arrayWithObjects:(id)first, ...;
+ (id)arrayWithArray:(NSArray *)arr;
@end
@interface NSMutableString (SBExtra)
+ (id)stringWithString:(NSString *)s;
- (void)appendFormat:(NSString *)format, ...;
@end
@interface NSArray (SBExtra4)
+ (id)array;
+ (id)arrayWithObject:(id)obj;
@end
@interface NSDictionary (SBExtra2)
+ (id)dictionary;
+ (id)dictionaryWithDictionary:(NSDictionary *)d;
@end
@interface UIView (SBExtra3)
@property (nonatomic) BOOL opaque;
@end

// ---- 1.2.1 稽核修復需要的宣告 ----
typedef struct { CGFloat top, left, bottom, right; } UIEdgeInsets;
static inline UIEdgeInsets UIEdgeInsetsMake(CGFloat t, CGFloat l, CGFloat b, CGFloat r) {
    UIEdgeInsets e; e.top = t; e.left = l; e.bottom = b; e.right = r; return e;
}
@class UIGestureRecognizer;
@interface UIGestureRecognizer : NSObject
- (id)initWithTarget:(id)target action:(SEL)action;
@property (nonatomic, readonly) UIView *view;
@property (nonatomic) BOOL cancelsTouchesInView;
@property (nonatomic) BOOL enabled;
@end
@interface UITapGestureRecognizer : UIGestureRecognizer
@end
@interface UIView (SBExtra4)
@property (nonatomic, readonly) UIEdgeInsets safeAreaInsets;
@property (nonatomic) BOOL userInteractionEnabled;
@property (nonatomic) BOOL clipsToBounds;
- (void)addGestureRecognizer:(UIGestureRecognizer *)gr;
@end
@interface UILabel (SBExtra2)
@property (nonatomic) NSInteger lineBreakMode;
@end
@interface UIButton (SBExtra2)
@property (nonatomic) NSInteger contentHorizontalAlignment;
@property (nonatomic) UIEdgeInsets titleEdgeInsets;
@end
@interface UINavigationController (SBExtra3)
- (void)setNavigationBarHidden:(BOOL)hidden animated:(BOOL)animated;
@end
@interface UIViewController (SBExtra2)
- (void)viewWillDisappear:(BOOL)animated;
@end

// UIWebView (legacy in-process WebKit; WKWebView's WebContent process is
// terminated immediately for platform/no-container jailbreak apps)
@class UIWebView;
@protocol UIWebViewDelegate
@optional
- (BOOL)webView:(UIWebView *)wv shouldStartLoadWithRequest:(NSURLRequest *)req
    navigationType:(NSInteger)type;
- (void)webViewDidStartLoad:(UIWebView *)wv;
- (void)webViewDidFinishLoad:(UIWebView *)wv;
- (void)webView:(UIWebView *)wv didFailLoadWithError:(NSError *)err;
@end
@interface UIWebView : UIView
@property (nonatomic, strong) id delegate;
@property (nonatomic, readonly) NSURLRequest *request;
@property (nonatomic, readonly) BOOL loading;
@property (nonatomic, readonly) BOOL canGoBack;
@property (nonatomic, readonly) BOOL canGoForward;
@property (nonatomic) BOOL scalesPageToFit;
- (void)loadRequest:(NSURLRequest *)request;
- (void)loadHTMLString:(NSString *)string baseURL:(NSURL *)baseURL;
- (void)goBack;
- (void)goForward;
- (void)reload;
- (void)stopLoading;
- (NSString *)stringByEvaluatingJavaScriptFromString:(NSString *)script;
@end
Class NSClassFromString(NSString *name);
@interface NSError (SBExtra)
- (id)initWithDomain:(NSString *)domain code:(NSInteger)code userInfo:(NSDictionary *)info;
@end
@interface NSUserDefaults (SBExtra)
- (void)registerDefaults:(NSDictionary *)dict;
@end
typedef void *CGContextRef;
void UIGraphicsBeginImageContextWithOptions(CGSize size, BOOL opaque, CGFloat scale);
CGContextRef UIGraphicsGetCurrentContext(void);
id UIGraphicsGetImageFromCurrentImageContext(void);
void UIGraphicsEndImageContext(void);
@interface CALayer (SBExtra)
- (void)renderInContext:(CGContextRef)ctx;
@end
@interface NSString (SBExtra2)
- (NSString *)stringByReplacingPercentEscapesUsingEncoding:(NSUInteger)enc;
@end
@interface NSError (SBExtra2)
- (NSInteger)code;
@end
@interface UIColor (SBExtra2)
+ (UIColor *)colorWithRed:(CGFloat)r green:(CGFloat)g blue:(CGFloat)b alpha:(CGFloat)a;
- (void *)CGColor;
@end
@interface CALayer (SBExtra2)
@property (nonatomic) CGFloat borderWidth;
@property (nonatomic) void *borderColor;
@property (nonatomic) CGFloat shadowOpacity;
@property (nonatomic) CGFloat shadowRadius;
@end
@interface UITextField (SBExtra2)
@property (nonatomic, strong) UIColor *textColor;
@property (nonatomic, strong) UIFont *font;
@end
@interface UINavigationBar : UIView
@property (nonatomic, strong) UIColor *tintColor;
@end
@interface UINavigationController (SBExtra2)
@property (nonatomic, readonly) UINavigationBar *navigationBar;
@end
@interface UIScrollView (SBExtra)
@property (nonatomic) BOOL showsHorizontalScrollIndicator;
@end
@interface NSTimer : NSObject
+ (NSTimer *)scheduledTimerWithTimeInterval:(double)ti target:(id)t
    selector:(SEL)s userInfo:(id)info repeats:(BOOL)rep;
@end
double sqrt(double);
double ceil(double);
@interface NSArray (SBExtra)
- (BOOL)containsObject:(id)obj;
- (NSUInteger)indexOfObject:(id)obj;
@end
@interface NSDictionary (SBExtra2)
+ (NSDictionary *)dictionaryWithObjectsAndKeys:(id)first, ...;
@end
@interface NSNumber (SBExtra2)
+ (NSNumber *)numberWithInt:(int)v;
@end
@interface NSMutableDictionary (SBExtra2)
- (void)removeAllObjects;
@end
