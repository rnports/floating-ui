#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

@interface RCT_EXTERN_MODULE(RNPortsFloatingUIObserver, RCTEventEmitter)

RCT_EXTERN_METHOD(bindAncestorScroll:(NSString *)identifier referenceTag:(NSNumber *)referenceTag floatingTag:(NSNumber *)floatingTag)
RCT_EXTERN_METHOD(bindAncestorResize:(NSString *)identifier referenceTag:(NSNumber *)referenceTag floatingTag:(NSNumber *)floatingTag)
RCT_EXTERN_METHOD(bindLayoutShift:(NSString *)identifier referenceTag:(NSNumber *)referenceTag floatingTag:(NSNumber *)floatingTag)
RCT_EXTERN_METHOD(bindAnimationFrame:(NSString *)identifier referenceTag:(NSNumber *)referenceTag floatingTag:(NSNumber *)floatingTag)
RCT_EXTERN_METHOD(bindElementResize:(NSString *)identifier referenceTag:(NSNumber *)referenceTag floatingTag:(NSNumber *)floatingTag targets:(NSArray<NSNumber *> *)targets)
RCT_EXTERN_METHOD(unbindGroup:(NSString *)identifier)
RCT_EXTERN_METHOD(measure:(NSNumber *)referenceTag floatingTag:(NSNumber *)floatingTag resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(getDimensions:(NSNumber *)referenceTag floatingTag:(NSNumber *)floatingTag element:(NSString *)element resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(getElementDimensions:(NSNumber *)tag resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(getClippingGeometry:(NSNumber *)referenceTag floatingTag:(NSNumber *)floatingTag element:(NSString *)element ancestors:(BOOL)ancestors resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)


@end
