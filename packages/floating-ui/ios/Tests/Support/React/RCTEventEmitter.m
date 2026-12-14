#import "React/RCTEventEmitter.h"

@implementation RCTViewRegistry {
  NSMapTable<NSNumber *, UIView *> *_views;
}

- (instancetype)init {
  if ((self = [super init])) {
    _views = [NSMapTable strongToWeakObjectsMapTable];
  }
  return self;
}

- (UIView *)viewForReactTag:(NSNumber *)tag { return [_views objectForKey:tag]; }
- (void)setView:(UIView *)view forReactTag:(NSNumber *)tag {
  if (view) [_views setObject:view forKey:tag];
  else [_views removeObjectForKey:tag];
}

@end

@implementation RCTEventEmitter

- (instancetype)init {
  if ((self = [super init])) {
    _emittedEvents = [NSMutableArray new];
    _emitterLifecycleOnMainThread = [NSMutableArray new];
    _viewRegistry_DEPRECATED = [RCTViewRegistry new];
  }
  return self;
}

+ (BOOL)requiresMainQueueSetup { return NO; }
- (NSArray<NSString *> *)supportedEvents { return @[]; }
- (void)sendEventWithName:(NSString *)name body:(id)body {
  [_emittedEvents addObject:@{ @"name": name, @"body": body }];
}
- (void)addListener:(NSString *)eventName { [_emitterLifecycleOnMainThread addObject:@(NSThread.isMainThread)]; }
- (void)removeListeners:(double)count { [_emitterLifecycleOnMainThread addObject:@(NSThread.isMainThread)]; }
- (void)invalidate { [_emitterLifecycleOnMainThread addObject:@(NSThread.isMainThread)]; }

@end
