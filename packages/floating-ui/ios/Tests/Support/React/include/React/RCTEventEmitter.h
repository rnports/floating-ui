#import <UIKit/UIKit.h>

typedef void (^RCTPromiseResolveBlock)(id _Nullable result);
typedef void (^RCTPromiseRejectBlock)(NSString * _Nonnull code, NSString * _Nonnull message,
                                      NSError * _Nullable error);

NS_ASSUME_NONNULL_BEGIN
@protocol RCTBridgeModule <NSObject>
@optional
- (NSDictionary * _Null_unspecified)constantsToExport;
@end

@interface RCTViewRegistry : NSObject
- (UIView * _Nullable)viewForReactTag:(NSNumber *)tag;
- (void)setView:(UIView * _Nullable)view forReactTag:(NSNumber *)tag;
@end

@interface RCTEventEmitter : NSObject <RCTBridgeModule>
@property (nonatomic, strong, nullable) RCTViewRegistry *viewRegistry_DEPRECATED;
@property (nonatomic, strong, readonly) NSMutableArray<NSDictionary *> *emittedEvents;
+ (BOOL)requiresMainQueueSetup;
- (NSArray<NSString *> * _Null_unspecified)supportedEvents;
- (void)sendEventWithName:(NSString *)name body:(id)body;
@property (nonatomic, strong, readonly) NSMutableArray<NSNumber *> *emitterLifecycleOnMainThread;
- (void)addListener:(NSString * _Null_unspecified)eventName;
- (void)removeListeners:(double)count;
- (void)invalidate;
@end
NS_ASSUME_NONNULL_END
