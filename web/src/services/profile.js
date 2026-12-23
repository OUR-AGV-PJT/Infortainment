import {
  normalizeEmail,
  validateNickname,
} from '../../../functions/lib/policies.js';

// 서버 함수가 없거나 닿지 않을 때만 참. 함수가 입력을 거부한 경우와 함수 내부 오류는 해당하지 않습니다.
// 브라우저에서 없는 함수를 부르면 응답을 읽지 못해 SDK가 "internal [0]"을 돌려줍니다.
export function functionMissing(error) {
  return (
    [
      'functions/not-found',
      'functions/unavailable',
      'functions/deadline-exceeded',
    ].includes(error?.code) ||
    (error?.code === 'functions/internal' &&
      /^internal( \[0\])?$/.test(error.message))
  );
}
// functions/api.js의 ensureProfile이 만드는 문서와 같은 모양
export function profileDocuments({ account, nickname, createdAt }) {
  const email = normalizeEmail(account.email),
    name = validateNickname(
      nickname ??
        (account.displayName?.trim() || email.split('@')[0]).slice(0, 30),
    );
  return {
    user: {
      uid: account.uid,
      nickname: name,
      email,
      role: 'user',
      photoURL: '',
      backgroundURL: '',
      createdAt,
    },
    publicProfile: { uid: account.uid, nickname: name, photoURL: '' },
  };
}
