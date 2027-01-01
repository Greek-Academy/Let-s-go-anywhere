import { PersonalSyncNotice } from './PersonalSyncStatus'
import { StorageNotice } from './StorageStatus'
import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { BatteryFull, CarFront, Check, Signal, Wifi, X } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { useApp } from '../state/AppState'
import { usePageNavigation } from '../hooks/usePageNavigation'
import { BottomNavigation } from './ui'
import { isNativeApp } from '../platform/runtime'

export function MobileFrame({ children }: { children: ReactNode }) {
  const { state, message, messageAction, toast, memoryOnly } = useApp()
  const location = useLocation()
  const stageRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const journey = location.pathname === '/search/journey'
  const welcome = location.pathname === '/welcome'
  const guide = location.pathname === '/guide' || location.pathname === '/onboarding/guide'
  const onboarding =
    welcome ||
    journey ||
    guide ||
    location.pathname.startsWith('/onboarding') ||
    (!state.onboarded && location.pathname === '/search/access')
  const mapMode =
    location.pathname === '/cars'
      ? memoryOnly
        ? state.map.mode
        : state.realMap.mode
      : location.pathname === '/cars/sample'
        ? state.map.mode
        : ''
  const map = mapMode === 'map'
  usePageNavigation(scrollRef, mapMode)
  useLayoutEffect(() => {
    if (isNativeApp) return
    const stage = stageRef.current
    const frame = frameRef.current
    if (!stage || !frame) return
    const fitPhone = () => {
      // Keep the screen and its contents in proportion, even in a short PC window.
      const scale = Math.min(
        0.9,
        stage.clientWidth / frame.offsetWidth,
        stage.clientHeight / frame.offsetHeight,
      )
      stage.style.setProperty('--phone-scale', String(scale))
    }
    fitPhone()
    const observer = new ResizeObserver(fitPhone)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="desktop-stage">
      <div className="prototype-label">
        <CarFront size={17} />
        <span>Drive+</span>
        <i />
        試験版
      </div>
      <div className="device-stage" ref={stageRef}>
        <div
          ref={frameRef}
          className={`mobile-frame ${state.settings.largeText ? (state.settings.extraLargeText ? 'large-text extra-large-text' : 'large-text') : ''} ${state.settings.reducedMotion ? 'reduced-motion' : ''}`}
        >
          <div
            className={`phone-screen ${welcome ? 'welcome-screen' : ''} ${journey ? 'search-journey-screen' : ''} ${guide ? 'drive-guide-screen' : ''}`}
            onClickCapture={(event) => {
              // WebKit does not focus a pointer-activated button by default. Record
              // the trigger before a sheet mounts, so closing it can return there.
              const button = (event.target as Element).closest<HTMLButtonElement>('button')
              if (button && !button.disabled) button.focus({ preventScroll: true })
            }}
          >
            <div className={`status-bar ${welcome ? 'status-light' : ''}`} aria-hidden="true">
              <span>9:41</span>
              <div className="dynamic-island" />
              <div className="status-icons">
                <Signal size={14} fill="currentColor" />
                <Wifi size={15} />
                <BatteryFull size={20} />
              </div>
            </div>
            <StorageNotice />
            <PersonalSyncNotice />
            <main
              ref={scrollRef}
              className={`app-main ${map ? 'map-main' : ''} ${onboarding ? 'onboarding-main' : ''} ${journey ? 'search-journey-main' : ''} ${guide ? 'drive-guide-main' : ''}`}
              id="app-scroll"
              tabIndex={-1}
              aria-label="メインコンテンツ"
            >
              {children}
            </main>
            {!onboarding && <BottomNavigation />}
            {onboarding && (
              <div
                className={`onboarding-indicator ${welcome ? 'light' : ''}`}
                aria-hidden="true"
              />
            )}
            <div id="overlay-root" />
            <div
              className={`toast ${message ? 'visible' : ''} ${messageAction ? 'toast-action' : ''}`}
              role="status"
              aria-live="polite"
            >
              {message && (
                <>
                  <Check size={16} />
                  <span>{message}</span>
                  {messageAction && (
                    <>
                      <button autoFocus onClick={messageAction.run}>
                        {messageAction.label}
                      </button>
                      <button
                        aria-label="通知を閉じる"
                        onClick={() => {
                          toast('')
                          document.getElementById('app-scroll')?.focus({ preventScroll: true })
                        }}
                      >
                        <X size={16} />
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      <p className="prototype-caption">
        「いつか」を、今度の休日に。<span>Drive+（試験版）</span>
      </p>
    </div>
  )
}
