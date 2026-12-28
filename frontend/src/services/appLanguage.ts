import { computed, ref } from 'vue'

export type AppLanguage = 'system' | 'en' | 'ko'
const storageKey = 'lingualoop-app-language'
const valid = (value: unknown): value is AppLanguage => ['system', 'en', 'ko'].includes(String(value))
function read(): AppLanguage {
  try { const value = localStorage.getItem(storageKey); return valid(value) ? value : 'system' }
  catch { return 'system' }
}
function systemLanguage(): 'en' | 'ko' {
  if (typeof navigator === 'undefined') return 'en'
  for (const language of navigator.languages || [navigator.language]) {
    if (/^ko(?:-|$)/i.test(language)) return 'ko'
    if (/^en(?:-|$)/i.test(language)) return 'en'
  }
  return 'en'
}
export const appLanguage = ref<AppLanguage>(read())
const system = ref(systemLanguage())
export const locale = computed(() => appLanguage.value === 'system' ? system.value : appLanguage.value)
function apply() { if (typeof document !== 'undefined') document.documentElement.lang = locale.value }
export function setAppLanguage(value: AppLanguage) {
  if (!valid(value)) return
  appLanguage.value = value
  try { localStorage.setItem(storageKey, value) } catch { /* Keep the in-memory choice. */ }
  apply()
}
if (typeof window !== 'undefined') {
  window.addEventListener('languagechange', () => { system.value = systemLanguage(); apply() })
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) { appLanguage.value = read(); apply() }
  })
}
apply()

// Source text belongs to the course; pass only interface messages to this catalog.
const korean: Record<string, string> = {
  'Main navigation': '주 메뉴', 'Library': '라이브러리', 'Review': '복습', 'Settings': '설정',
  'Appearance': '화면 모드', 'Use your device appearance.': '기기의 화면 모드 설정을 따릅니다.',
  'Always use the light theme.': '항상 라이트 테마를 사용합니다.',
  'Always use the dark theme.': '항상 다크 테마를 사용합니다.',
  'Play audio': '음성 재생',
  'Remove': '삭제',
  'All': '전체',
  'Loading your review list': '복습 목록을 불러오는 중',
  'Filter by language': '언어별 필터',
  'Studied': '학습 완료',
  'Unable to save study progress.': '학습 진행 상황을 저장하지 못했습니다.',
  'No {language} expressions yet': '아직 저장한 {language} 표현이 없습니다',
  'Reach the end of any {language} lesson to add it here automatically.': '{language} 레슨을 끝까지 읽으면 표현이 여기에 자동으로 추가됩니다.',
  'Reach the end of a lesson to add it here automatically.': '레슨을 끝까지 읽으면 표현이 여기에 자동으로 추가됩니다.',
  'Browse {language} lessons': '{language} 레슨 둘러보기',
  'Remove {expression} from review': '복습 목록에서 {expression} 삭제',
  'Sign in to see your review list.': '복습 목록을 보려면 로그인하세요.',
  'Sign in required': '로그인이 필요합니다',
  'Sign in to save and review your studied vocabulary and expressions.': '학습한 어휘와 표현을 저장하고 복습하려면 로그인하세요.',
  'Nothing saved yet': '아직 저장한 표현이 없습니다',
  'Unable to load your review list.': '복습 목록을 불러오지 못했습니다.',
  'Unable to update your review list.': '복습 목록을 업데이트하지 못했습니다.',
  'Back to sign in': '로그인으로 돌아가기',
  'Your review list is empty.': '복습 목록이 비어 있습니다.', 'Browse library': '라이브러리 둘러보기',
  'Listen to all examples': '예문 전체 듣기', 'Listen to this example': '이 예문 듣기',
  'Stop example audio': '예문 재생 정지',
  'Lesson audio is unavailable right now.': '지금은 학습 음성을 재생할 수 없습니다.',
  'Date unavailable': '날짜 정보 없음', 'App language': '앱 언어', 'System': '시스템', 'English': '영어', 'Korean': '한국어',
  'Japanese': '일본어', 'Chinese': '중국어', 'Light': '라이트', 'Dark': '다크',
  'Choose the language used throughout LinguaLoop. Lesson content stays in its original language.': 'LinguaLoop 전체에 표시할 언어를 선택하세요. 학습 콘텐츠의 언어는 바뀌지 않습니다.',
  'Use your device language.': '기기의 언어 설정을 따릅니다.',
  'Current system language: {language}': '현재 시스템 언어: {language}',
  'Display the app in English.': '앱을 영어로 표시합니다.', 'Display the app in Korean.': '앱을 한국어로 표시합니다.',
  'LinguaLoop home': 'LinguaLoop 홈', 'Open settings and account': '설정 및 계정 열기',
  'Appearance: {current}. Switch to {next}': '화면 모드: {current}. {next}(으)로 변경',
  'Switch to {mode} appearance': '{mode} 화면 모드로 변경',
  'Loading account': '계정 불러오는 중', 'Signed in as {name}': '{name}님으로 로그인됨',
  'Signing out…': '로그아웃 중…', 'Sign out': '로그아웃', 'Retry account': '계정 다시 불러오기',
  'Sign in with KakaoTalk': '카카오톡으로 로그인', 'Sign in': '로그인',
  'Loading your session': '로그인 정보 불러오는 중', 'Try again': '다시 시도',
  'MAKE A LITTLE ROOM FOR LANGUAGES': '일상에 언어를 더하세요',
  'Keep your language': '언어 학습을', 'learning in motion.': '꾸준히 이어가세요.',
  'English, Japanese, and Chinese expressions, Korean meanings, and examples that make them stick.': '영어, 일본어, 중국어 표현을 한국어 뜻과 예문으로 익혀 보세요.',
  'Continue with KakaoTalk →': '카카오톡으로 시작하기 →', 'A little language, every day.': '매일 조금씩, 새로운 언어.',
  'Continue with Google': 'Google로 계속하기',
  'READ · RECALL · REPEAT': '읽고 · 떠올리고 · 반복하세요', 'Your next expression': '다음 표현이', 'is waiting.': '기다리고 있어요.',
  'Learn it in context. Make it your own.': '문맥 속에서 배우고, 나만의 표현으로 만드세요.',
  'Choose a category to start learning.': '학습할 영역을 선택하세요.',
  'Choose a category to review.': '복습할 영역을 선택하세요.',
  'Study categories': '학습 영역',
  'Review categories': '복습 영역',
  'Choose a language to browse exam vocabulary.': '어휘를 살펴볼 학습 언어를 선택하세요.',
  'Choose a language to explore its expressions.': '표현을 살펴볼 학습 언어를 선택하세요.',
  'Choose a test to browse its vocabulary.': '어휘를 살펴볼 시험을 선택하세요.',
  'Vocabulary lists by language': '언어별 어휘 목록',
  '{language} vocabulary': '{language} 어휘',
  '{language} vocabulary categories': '{language} 어휘 시험 목록',
  'Korean SAT': '수능', 'TOEIC': 'TOEIC', 'TOEFL': 'TOEFL', 'IELTS': 'IELTS', 'JLPT': 'JLPT',
  'No vocabulary data yet': '아직 등록된 어휘가 없습니다',
  '{course} vocabulary isn’t available yet. Check back soon.': '아직 {course} 어휘 데이터가 준비되지 않았습니다. 곧 추가될 예정입니다.',
  'Expression lists by language': '언어별 표현 목록', 'Lesson library': '학습 자료실',
  '{language} expressions': '{language} 표현', '{language} lessons': '{language} 학습 자료',
  'Loading {language} lessons': '{language} 학습 자료 불러오는 중', 'Loading more lessons': '학습 자료 더 불러오는 중',
  'Loading lesson detail': '학습 내용 불러오는 중',
  'Lesson': '학습 자료', 'Lesson text unavailable': '학습 내용을 표시할 수 없습니다',
  'Open the lesson to view available context.': '학습 자료를 열어 내용을 확인하세요.',
  'Your first expression is on its way.': '첫 번째 표현을 준비하고 있어요.',
  'No {language} lessons are available yet.': '아직 {language} 학습 자료가 없습니다.', 'Refresh lessons': '학습 자료 새로고침', 'Load more lessons': '학습 자료 더 보기',
  'Lessons on this page': '이 페이지의 학습 자료',
  'Press Back once more to leave the app.': '앱을 종료하려면 뒤로 가기를 한 번 더 누르세요.',
  'Leave LinguaLoop?': 'LinguaLoop를 종료할까요?', 'Are you sure you want to leave the app?': '앱을 종료하시겠어요?',
  'Stay': '계속하기', 'Leave': '종료', 'Back to top': '맨 위로', 'Loading view': '화면 불러오는 중',
  'Lesson detail': '학습 내용', 'Lesson sections': '학습 내용 구분', 'Expressions': '표현', 'Examples': '예문',
  'Share lesson': '레슨 공유', 'Lesson copied to clipboard': '레슨을 클립보드에 복사했어요', 'Copy this lesson text': '이 레슨 텍스트 복사하기',
  'Share website': '웹사이트 공유', 'Website link copied': '웹사이트 링크를 복사했어요', 'Copy website link': '웹사이트 링크 복사하기',
  'Vocabulary': '어휘', 'Expression': '표현', 'Review type': '복습 유형',
  'Words': '단어', 'Idioms': '숙어',
  'Korean SAT category': '수능 어휘 구분',
  'Filter by level': '레벨별 필터',
  'Day {day}': 'Day {day}',
  '1 word': '1개 어휘',
  '{count} words': '{count}개 어휘',
  '{course} {level} days': '{course} {level} Day 목록',
  'Loading {course} days': '{course} Day 목록 불러오는 중',
  'Loading Day {day} vocabulary': 'Day {day} 어휘 불러오는 중',
  'No days available for this level yet.': '이 레벨에는 아직 등록된 Day가 없습니다.',
  'Loading {course} vocabulary': '{course} 어휘 불러오는 중',
  'Loading more vocabulary': '어휘 더 불러오는 중',
  'Loading vocabulary detail': '어휘 상세 내용 불러오는 중',
  'Load more vocabulary': '어휘 더 보기',
  'Refresh vocabulary': '어휘 새로고침',
  'No matching vocabulary': '일치하는 어휘가 없습니다',
  'Try a different search term or level filter.': '다른 검색어나 레벨 필터를 선택해 보세요.',
  'Vocabulary is unavailable right now. Please try again.': '지금은 어휘 데이터를 불러올 수 없습니다. 다시 시도하세요.',
  'This vocabulary entry is no longer available.': '이 어휘 항목은 더 이상 제공되지 않습니다.',
  'Vocabulary detail': '어휘 상세',
  'Share vocabulary': '어휘 공유',
  'Vocabulary copied to clipboard': '어휘를 클립보드에 복사했어요',
  'Copy this vocabulary text': '이 어휘 텍스트 복사하기',
  'Words on this page': '이 페이지의 어휘',
  'Meanings': '뜻',
  'Collocations': '자주 쓰이는 표현',
  'Word family': '파생어',
  'Synonyms': '유의어',
  'Antonyms': '반의어',
  'Audio is unavailable right now.': '지금은 음성을 재생할 수 없습니다.',
  'No saved vocabulary yet': '아직 저장한 어휘가 없습니다',
  'No {language} vocabulary yet': '아직 저장한 {language} 어휘가 없습니다',
  'Browse vocabulary': '어휘 둘러보기',
  'Browse {language} vocabulary': '{language} 어휘 둘러보기',
  'Reach the end of any word detail page to add it here automatically.': '어휘 상세 페이지를 끝까지 읽으면 여기에 자동으로 추가됩니다.',
  'Vocabulary you study will appear here.': '학습한 어휘가 여기에 표시됩니다.', 'Meaning': '뜻과 해설', 'Dialogue': '대화',
  'Expressions are unavailable for this lesson.': '이 학습 자료에는 표시할 표현이 없습니다.',
  'No examples supplied for this expression.': '이 표현에는 제공된 예문이 없습니다.',
  'Vocabulary is unavailable for this lesson.': '이 학습 자료에는 제공된 어휘가 없습니다.',
  'This section is unavailable. Compare the original lesson below.': '이 내용을 표시할 수 없습니다. 아래 원본 학습 자료를 확인하세요.',
  'View original lesson image ↗': '원본 학습 이미지 보기 ↗',
  'Read the source article ↗': '원문 기사 읽기 ↗',
  'Extracted from a lesson image. If something looks off, compare the original.': '학습 이미지에서 추출한 내용입니다. 이상한 부분은 원본과 비교해 주세요.',
  'Extracted from a lesson image with incomplete or uncertain text. If something looks off, compare the original.': '학습 이미지에서 추출한 내용에 누락되거나 불확실한 부분이 있습니다. 원본과 비교해 주세요.',
  'Loading dialogue bubbles': '대화 불러오는 중', 'Dialogue is unavailable for this lesson.': '이 학습 자료에는 제공된 대화가 없습니다.',
  'KOREAN TRANSLATION': '한국어 번역', 'Dialogue between characters A and B': 'A와 B의 대화',
  'LinguaLoop update': 'LinguaLoop 업데이트', 'Update available': '업데이트 가능',
  'Updating refreshes this page.': '업데이트하면 페이지가 새로고침됩니다.',
  'Updating…': '업데이트 중…', 'Update now': '지금 업데이트', 'Dismiss update notification': '업데이트 알림 닫기', 'Dismiss': '닫기',
  'Couldn’t load the update. Check your connection and try again.': '업데이트를 불러오지 못했습니다. 연결 상태를 확인하고 다시 시도하세요.',
  'Unable to load your session. Please try again.': '로그인 정보를 불러오지 못했습니다. 다시 시도하세요.',
  'Unable to sign out. Please try again.': '로그아웃하지 못했습니다. 다시 시도하세요.',
  'Your session has expired. Please sign in again.': '로그인이 만료되었습니다. 다시 로그인하세요.',
  'This lesson is no longer available.': '이 학습 자료는 더 이상 제공되지 않습니다.',
  'Lessons are unavailable right now. Please try again.': '지금은 학습 자료를 불러올 수 없습니다. 다시 시도하세요.',
}
export function t(message: string, values: Record<string, string | number> = {}): string {
  const translated = locale.value === 'ko' ? korean[message] || message : message
  return translated.replace(/\{(\w+)\}/g, (match, key: string) => String(values[key] ?? match))
}
