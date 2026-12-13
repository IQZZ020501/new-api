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
import {
  Children,
  isValidElement,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'

import { Main } from './main'
import { PageFooterProvider } from './page-footer'

type SlotProps = { children?: ReactNode }

function SectionPageLayoutTitle(_props: SlotProps) {
  return null
}
SectionPageLayoutTitle.displayName = 'SectionPageLayout.Title'

function SectionPageLayoutActions(_props: SlotProps) {
  return null
}
SectionPageLayoutActions.displayName = 'SectionPageLayout.Actions'

function SectionPageLayoutContent(_props: SlotProps) {
  return null
}
SectionPageLayoutContent.displayName = 'SectionPageLayout.Content'

function SectionPageLayoutBreadcrumb(_props: SlotProps) {
  return null
}
SectionPageLayoutBreadcrumb.displayName = 'SectionPageLayout.Breadcrumb'

function SectionPageLayoutHeaderExtra(_props: SlotProps) {
  return null
}
SectionPageLayoutHeaderExtra.displayName = 'SectionPageLayout.HeaderExtra'

export type SectionPageLayoutProps = {
  children: ReactNode
  fixedContent?: boolean
  flush?: boolean
}

export function SectionPageLayout(props: SectionPageLayoutProps) {
  const [footerContainer, setFooterContainer] = useState<HTMLDivElement | null>(
    null
  )

  let title: ReactNode = null
  let actions: ReactNode = null
  let content: ReactNode = null
  let breadcrumb: ReactNode = null
  let headerExtra: ReactNode = null

  Children.forEach(props.children, (node) => {
    if (!isValidElement(node)) return
    const child = node as ReactElement<SlotProps>
    if (child.type === SectionPageLayoutTitle) {
      title = child.props.children
    } else if (child.type === SectionPageLayoutActions) {
      actions = child.props.children
    } else if (child.type === SectionPageLayoutContent) {
      content = child.props.children
    } else if (child.type === SectionPageLayoutBreadcrumb) {
      breadcrumb = child.props.children
    } else if (child.type === SectionPageLayoutHeaderExtra) {
      headerExtra = child.props.children
    }
  })

  let contentClassName =
    'min-h-0 flex-1 overflow-auto px-5 pt-2 pb-8 sm:px-8 sm:pt-3 sm:pb-10'
  if (props.flush && props.fixedContent) {
    contentClassName = 'min-h-0 flex-1 overflow-hidden p-0'
  } else if (props.flush) {
    contentClassName = 'min-h-0 flex-1 overflow-auto p-0'
  } else if (props.fixedContent) {
    contentClassName =
      'min-h-0 flex-1 overflow-hidden px-5 pt-2 pb-4 sm:px-8 sm:pt-3 sm:pb-5'
  }

  return (
    <PageFooterProvider container={footerContainer}>
      <Main>
        <div className='shrink-0 px-5 pt-5 pb-3 sm:px-8 sm:pt-7 sm:pb-3.5'>
          {breadcrumb != null && (
            <div className='mb-1.5 sm:mb-2'>{breadcrumb}</div>
          )}
          <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-3'>
            <div className='flex min-w-0 flex-1 flex-wrap items-center gap-4'>
              <h2 className='truncate text-2xl font-semibold tracking-[-0.025em] sm:text-[28px]'>
                {title}
              </h2>
              {headerExtra != null && (
                <div className='flex min-w-0 items-center'>{headerExtra}</div>
              )}
            </div>
            {actions != null && (
              <div className='flex shrink-0 flex-wrap items-center justify-end gap-2'>
                {actions}
              </div>
            )}
          </div>
        </div>

        <div className={contentClassName}>{content}</div>

        <div
          ref={setFooterContainer}
          className='border-border/70 bg-background/80 shrink-0 border-t px-5 py-2.5 backdrop-blur-md empty:hidden sm:px-8'
        />
      </Main>
    </PageFooterProvider>
  )
}

SectionPageLayout.Title = SectionPageLayoutTitle
SectionPageLayout.Actions = SectionPageLayoutActions
SectionPageLayout.Content = SectionPageLayoutContent
SectionPageLayout.Breadcrumb = SectionPageLayoutBreadcrumb
SectionPageLayout.HeaderExtra = SectionPageLayoutHeaderExtra
