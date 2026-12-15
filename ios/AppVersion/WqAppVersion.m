#import <Foundation/Foundation.h>
#import <React/RCTBridgeModule.h>

/**
 * 原生版本信息 RN 桥（iOS）：读取安装包 Info.plist 的
 * CFBundleShortVersionString / CFBundleVersion，
 * 供「关于我们」展示与版本更新检查（JS 侧见 src/utils/version.ts）。
 * constantsToExport 同步可读，无需异步调用。
 */
@interface WqAppVersion : NSObject <RCTBridgeModule>
@end

@implementation WqAppVersion

RCT_EXPORT_MODULE(AppVersion);

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (NSDictionary *)constantsToExport
{
  NSDictionary *info = NSBundle.mainBundle.infoDictionary;
  return @{
    @"nativeVersion" : info[@"CFBundleShortVersionString"] ?: @"",
    @"nativeBuild" : info[@"CFBundleVersion"] ?: @""
  };
}

@end
