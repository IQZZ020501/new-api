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
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'

import { ImageGallery } from '../components/image-gallery'
import { PromptComposer } from '../components/prompt-composer'
import { StudioControls } from '../components/studio-controls'
import type { GeneratedImageItem, ImageModelItem } from '../types'

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

const noop = () => {}

const sampleModels: ImageModelItem[] = [
  {
    id: 'gpt-image-2.6',
    supportedEndpointTypes: ['image-generation'],
    isImageModel: true,
    priceLabel: '$0.4',
  },
  {
    id: 'dall-e-3',
    supportedEndpointTypes: ['image-generation'],
    isImageModel: true,
  },
]

const sampleGeneratedItem: GeneratedImageItem = {
  id: 'img-1',
  mode: 'edit',
  referenceCount: 2,
  src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
  mimeType: 'image/png',
  prompt: 'Minimalist ceramic mug on oak table',
  model: 'gpt-image-2.6',
  size: '1536x1024',
  quality: 'high',
  durationMs: 4200,
  createdAt: Date.UTC(2026, 11, 25, 10, 0, 0),
}

describe('Image studio components', () => {
  test('renders GPT-Image-2 capsule pills for model, 2K ratio, quality, count, and advanced options', () => {
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <StudioControls
          models={sampleModels}
          showAllModels={false}
          onShowAllModelsChange={noop}
          model='gpt-image-2.6'
          onModelChange={noop}
          size='2048x1152'
          onSizeChange={noop}
          customSize=''
          onCustomSizeChange={noop}
          quality='high'
          onQualityChange={noop}
          count={2}
          onCountChange={noop}
          outputFormat='auto'
          onOutputFormatChange={noop}
          background='auto'
          onBackgroundChange={noop}
          style='auto'
          onStyleChange={noop}
        />
      </I18nextProvider>
    )

    assert.match(html, /gpt-image-2\.6/)
    assert.match(html, /16:9 · 2K/)
    assert.match(html, /High/)
    assert.match(html, /aria-label="Aspect Ratio &amp; Size"/)
    assert.match(html, /aria-label="Image Quality"/)
    assert.match(html, /aria-label="Advanced Parameters"/)
  })

  test('adapts size, quality, and locked count pill for dall-e-3', () => {
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <StudioControls
          models={sampleModels}
          showAllModels={false}
          onShowAllModelsChange={noop}
          model='dall-e-3'
          onModelChange={noop}
          size='1792x1024'
          onSizeChange={noop}
          customSize=''
          onCustomSizeChange={noop}
          quality='hd'
          onQualityChange={noop}
          count={1}
          onCountChange={noop}
          outputFormat='auto'
          onOutputFormatChange={noop}
          background='auto'
          onBackgroundChange={noop}
          style='auto'
          onStyleChange={noop}
        />
      </I18nextProvider>
    )

    assert.match(html, /16:9/)
    assert.match(html, /HD/)
    assert.match(html, /title="Fixed to 1 for this model"/)
  })

  test('shows fixed Standard badge without quality picker for dall-e-2', () => {
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <StudioControls
          models={sampleModels}
          showAllModels={false}
          onShowAllModelsChange={noop}
          model='dall-e-2'
          onModelChange={noop}
          size='512x512'
          onSizeChange={noop}
          customSize=''
          onCustomSizeChange={noop}
          quality='auto'
          onQualityChange={noop}
          count={1}
          onCountChange={noop}
          outputFormat='auto'
          onOutputFormatChange={noop}
          background='auto'
          onBackgroundChange={noop}
          style='auto'
          onStyleChange={noop}
        />
      </I18nextProvider>
    )

    assert.match(html, /Standard/)
    assert.doesNotMatch(html, /aria-label="Image Quality"/)
    assert.doesNotMatch(html, /aria-label="Advanced Parameters"/)
  })

  test('renders empty state, generating skeletons, and generated gallery cards', () => {
    const emptyHtml = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <ImageGallery
          items={[]}
          isGenerating={false}
          pendingCount={1}
          pendingSize='1024x1024'
          elapsedSeconds={0}
          onPreview={noop}
          onDownload={noop}
          onCopyPrompt={noop}
          onReuseParams={noop}
          onEditFromResult={noop}
          onDeleteItem={noop}
          onClearAll={noop}
        />
      </I18nextProvider>
    )
    assert.match(emptyHtml, /Ready to create your first image/)

    const loadingHtml = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <ImageGallery
          items={[]}
          isGenerating
          pendingCount={2}
          pendingSize='1536x1024'
          elapsedSeconds={5}
          onPreview={noop}
          onDownload={noop}
          onCopyPrompt={noop}
          onReuseParams={noop}
          onEditFromResult={noop}
          onDeleteItem={noop}
          onClearAll={noop}
        />
      </I18nextProvider>
    )
    assert.equal((loadingHtml.match(/Generating\.\.\. 5s/g) ?? []).length, 2)

    const galleryHtml = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <ImageGallery
          items={[sampleGeneratedItem]}
          isGenerating={false}
          pendingCount={1}
          pendingSize='1536x1024'
          elapsedSeconds={0}
          onPreview={noop}
          onDownload={noop}
          onCopyPrompt={noop}
          onReuseParams={noop}
          onEditFromResult={noop}
          onDeleteItem={noop}
          onClearAll={noop}
        />
      </I18nextProvider>
    )
    assert.match(galleryHtml, /Minimalist ceramic mug on oak table/)
    assert.match(galleryHtml, /Edited/)
    assert.match(galleryHtml, /Edit further/)
    assert.match(galleryHtml, /gpt-image-2\.6/)
    assert.match(galleryHtml, /1536x1024/)
    assert.match(galleryHtml, /4\.2s/)
    assert.match(galleryHtml, /Clear gallery/)
  })

  test('renders unified PromptComposer in generate and image edit modes', () => {
    const idleHtml = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <PromptComposer
          mode='generate'
          onModeChange={noop}
          referenceImages={[]}
          maskImage={null}
          onAddReferenceImages={noop}
          onRemoveReferenceImage={noop}
          onClearReferenceImages={noop}
          onSetMaskImage={noop}
          prompt='Sunset over Fuji'
          onPromptChange={noop}
          onSubmit={noop}
          onCancel={noop}
          isGenerating={false}
          canSubmit
          headerRight={<span>API Key Slot</span>}
          controlsDock={<span>Controls Dock Slot</span>}
        />
      </I18nextProvider>
    )
    assert.match(idleHtml, /role="tablist"/)
    assert.match(idleHtml, /Text to Image/)
    assert.match(idleHtml, /Image Edit/)
    assert.match(idleHtml, /API Key Slot/)
    assert.match(idleHtml, /Controls Dock Slot/)
    assert.match(idleHtml, /Generate Image/)

    const editHtml = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <PromptComposer
          mode='edit'
          onModeChange={noop}
          referenceImages={[
            {
              id: 'ref-1',
              file: new File([new Uint8Array([1])], 'photo.png', {
                type: 'image/png',
              }),
              previewUrl: 'blob:http://localhost/ref-1',
              name: 'photo.png',
              sizeBytes: 2048,
            },
          ]}
          maskImage={null}
          onAddReferenceImages={noop}
          onRemoveReferenceImage={noop}
          onClearReferenceImages={noop}
          onSetMaskImage={noop}
          prompt='Replace background with snow'
          onPromptChange={noop}
          onSubmit={noop}
          onCancel={noop}
          isGenerating={false}
          canSubmit
        />
      </I18nextProvider>
    )
    assert.match(editHtml, /Reference Images/)
    assert.match(editHtml, /1 \/ 10/)
    assert.match(editHtml, /Add Mask/)
    assert.match(editHtml, /Edit Image/)

    const generatingHtml = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <PromptComposer
          mode='edit'
          onModeChange={noop}
          referenceImages={[]}
          maskImage={null}
          onAddReferenceImages={noop}
          onRemoveReferenceImage={noop}
          onClearReferenceImages={noop}
          onSetMaskImage={noop}
          prompt='Sunset over Fuji'
          onPromptChange={noop}
          onSubmit={noop}
          onCancel={noop}
          isGenerating
          canSubmit
        />
      </I18nextProvider>
    )
    assert.match(generatingHtml, /Stop/)
    assert.match(generatingHtml, /Editing your image with your API key\.\.\./)
  })
})
