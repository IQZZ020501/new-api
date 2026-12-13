/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { Link } from '@tanstack/react-router'
import { Wallet } from 'lucide-react'

import { NotificationPopover } from '@/components/notification-popover'
import { ProfileDropdown } from '@/components/profile-dropdown'
import { Search } from '@/components/search'
import { useNotifications } from '@/hooks/use-notifications'
import { useTopNavLinks } from '@/hooks/use-top-nav-links'
import { formatQuota } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'

import { defaultTopNavLinks } from '../config/top-nav.config'
import type { TopNavLink } from '../types'
import { Header } from './header'
import { SystemBrand } from './system-brand'
import { TopNav } from './top-nav'

type AppHeaderProps = {
  navLinks?: TopNavLink[]
  showTopNav?: boolean
  leftContent?: React.ReactNode
  showSearch?: boolean
  rightContent?: React.ReactNode
  showNotifications?: boolean
  showConfigDrawer?: boolean
  showProfileDropdown?: boolean
}

export function AppHeader({
  navLinks = defaultTopNavLinks,
  showTopNav = true,
  leftContent,
  showSearch = true,
  rightContent,
  showNotifications = true,
  showProfileDropdown = true,
}: AppHeaderProps) {
  const dynamicLinks = useTopNavLinks()
  const links = dynamicLinks.length > 0 ? dynamicLinks : navLinks
  const notifications = useNotifications()
  const user = useAuthStore((state) => state.auth.user)

  const centerNav =
    !leftContent && showTopNav && links.length > 0 ? (
      <TopNav links={links} />
    ) : null

  const rightSlot = rightContent ?? (
    <>
      {showSearch && (
        <div className='md:hidden'>
          <Search />
        </div>
      )}
      {user && (
        <Link
          to='/wallet'
          className='bg-card text-foreground hover:bg-muted/80 hidden h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium shadow-[0_1px_3px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.06] transition-colors sm:inline-flex dark:ring-white/[0.08]'
        >
          <Wallet className='text-primary size-3.5' />
          <span className='tabular-nums'>{formatQuota(user.quota ?? 0)}</span>
        </Link>
      )}
      {showNotifications && (
        <NotificationPopover
          open={notifications.popoverOpen}
          onOpenChange={notifications.setPopoverOpen}
          unreadCount={notifications.unreadCount}
          activeTab={notifications.activeTab}
          onTabChange={notifications.setActiveTab}
          notice={notifications.notice}
          announcements={notifications.announcements}
          loading={notifications.loading}
        />
      )}
      {showProfileDropdown && <ProfileDropdown />}
    </>
  )

  return (
    <Header center={centerNav} right={rightSlot}>
      <div className='md:hidden'>
        <SystemBrand variant='inline' />
      </div>
      {leftContent && <div className='flex items-center'>{leftContent}</div>}
    </Header>
  )
}
