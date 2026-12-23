import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import {
  onAuthStateChanged,
  signInAnonymously,
  signOut,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  reauthenticateWithPopup,
  updateProfile,
  deleteUser,
  getAdditionalUserInfo,
} from 'firebase/auth';
import {
  onSnapshot,
  doc,
  collection,
  query,
  orderBy,
  getDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import {
  ref as storageRef,
  uploadBytes,
  getDownloadURL,
} from 'firebase/storage';
import { getFirebase, friendlyError } from '../services/firebase.js';
import { functionMissing, profileDocuments } from '../services/profile.js';
import {
  validateImage,
  validateNickname,
} from '../../../functions/lib/policies.js';
export const useSession = defineStore('session', () => {
  const user = ref(null),
    profile = ref(null),
    profiles = ref([]),
    ready = ref(false),
    error = ref(''),
    local = ref(false);
  const member = computed(() =>
    ['user', 'admin'].includes(profile.value?.role),
  );
  const admin = computed(() => profile.value?.role === 'admin');
  let started,
    unsubscribeAuth,
    unsubscribeProfile,
    unsubscribeDirectory,
    joining = null,
    epoch = 0;
  async function init(retry = false) {
    if (retry) {
      unsubscribeAuth?.();
      unsubscribeProfile?.();
      unsubscribeDirectory?.();
      started = null;
    }
    if (started) return started;
    started = (async () => {
      try {
        const api = await getFirebase();
        local.value = api.local;
        unsubscribeAuth = onAuthStateChanged(api.auth, async (account) => {
          const version = ++epoch,
            joined = joining;
          unsubscribeProfile?.();
          unsubscribeDirectory?.();
          profile.value = null;
          profiles.value = [];
          user.value = account;
          // 가입 중에는 가입 화면을 유지해야 실패 안내가 사라지지 않습니다.
          ready.value = Boolean(joined);
          if (!account) {
            ready.value = true;
            return;
          }
          try {
            if (account.isAnonymous)
              profile.value = {
                uid: account.uid,
                nickname: 'SSAFY',
                role: 'default',
                photoURL: '',
                backgroundURL: '',
              };
            else {
              // register()·google()이 회원 정보를 만드는 중이면 그 결과를 기다림
              await (joined || ensureProfile(api, account));
              if (version !== epoch) return;
              unsubscribeProfile = onSnapshot(
                doc(api.db, 'users', account.uid),
                (snapshot) => {
                  if (version === epoch) {
                    profile.value = snapshot.data();
                    ready.value = true;
                  }
                },
                (cause) => {
                  if (version === epoch) {
                    fail(cause);
                    ready.value = true;
                  }
                },
              );
            }
            if (version !== epoch) return;
            unsubscribeDirectory = onSnapshot(
              query(collection(api.db, 'public_profiles'), orderBy('nickname')),
              (snapshot) => {
                if (version === epoch)
                  profiles.value = snapshot.docs.map((doc) => ({
                    ...doc.data(),
                    uid: doc.id,
                  }));
              },
              fail,
            );
            if (account.isAnonymous) ready.value = true;
            error.value = '';
          } catch (cause) {
            if (version === epoch) {
              fail(cause);
              ready.value = true;
            }
          }
        });
        await api.auth.authStateReady();
        if (!api.auth.currentUser) await signInAnonymously(api.auth);
      } catch (cause) {
        fail(cause);
        ready.value = true;
        started = null;
      }
    })();
    return started;
  }
  function fail(cause) {
    error.value = friendlyError(cause);
  }
  function refused(cause) {
    return cause?.code === 'permission-denied'
      ? Object.assign(
          new Error(
            '회원 정보를 저장할 권한이 없습니다. 관리자가 Firestore 규칙을 게시해야 이용할 수 있습니다.',
          ),
          { refused: true },
        )
      : cause;
  }
  async function ensureProfile(api, account, nickname) {
    try {
      await api.call('ensureProfile', nickname ? { nickname } : {});
    } catch (cause) {
      // 서버 함수를 올리지 않은 프로젝트에서는 저장된 회원 정보로 로그인하고, 없으면 직접 만듦
      const reference = doc(api.db, 'users', account.uid);
      if ((await getDoc(reference)).exists()) return;
      if (!functionMissing(cause)) throw cause;
      const rows = profileDocuments({
        account,
        nickname,
        createdAt: serverTimestamp(),
      });
      try {
        await runTransaction(api.db, async (transaction) => {
          if ((await transaction.get(reference)).exists()) return;
          transaction.set(reference, rows.user);
          transaction.set(
            doc(api.db, 'public_profiles', account.uid),
            rows.publicProfile,
          );
        });
      } catch (error) {
        throw refused(error);
      }
    }
  }
  async function join(signIn, nickname) {
    const api = await getFirebase();
    joining = (async () => {
      const result = await signIn(api.auth);
      // 도중에 끊겨도 다음 로그인에서 닉네임을 되살릴 수 있게 계정에도 남김
      if (nickname)
        await updateProfile(result.user, { displayName: nickname }).catch(
          () => {},
        );
      try {
        await ensureProfile(api, result.user, nickname);
      } catch (cause) {
        const created = nickname || getAdditionalUserInfo(result)?.isNewUser;
        if (
          !created ||
          !(cause.refused || cause.code === 'functions/invalid-argument')
        )
          throw cause;
        // 회원 정보가 거부되면 방금 만든 계정을 지워 같은 이메일로 다시 가입할 수 있게 함
        try {
          await deleteUser(result.user);
        } catch {
          throw cause;
        }
        await signInAnonymously(api.auth).catch(() => {});
        throw new Error(`가입을 취소했습니다. ${friendlyError(cause)}`);
      }
    })();
    try {
      await joining;
    } finally {
      joining = null;
    }
  }
  async function login(email, password, expectedUid) {
    const { auth } = await getFirebase();
    const result = await signInWithEmailAndPassword(
      auth,
      email.trim(),
      password,
    );
    if (expectedUid && result.user.uid !== expectedUid) {
      await signOut(auth);
      await signInAnonymously(auth);
      throw new Error('선택한 프로필의 이메일로 로그인해 주세요.');
    }
  }
  async function register(email, password, nickname) {
    const name = validateNickname(nickname);
    await join(
      (auth) => createUserWithEmailAndPassword(auth, email.trim(), password),
      name,
    );
  }
  async function google() {
    await join((auth) => signInWithPopup(auth, new GoogleAuthProvider()));
  }
  async function guest() {
    const { auth } = await getFirebase();
    await signOut(auth);
    await signInAnonymously(auth);
  }
  async function saveProfile(fields) {
    const api = await getFirebase();
    try {
      return await api.call('saveProfile', fields);
    } catch (cause) {
      if (!functionMissing(cause)) throw cause;
    }
    // 서버 함수가 없으면 닉네임만 직접 저장
    const uid = user.value.uid,
      nickname = validateNickname(fields.nickname),
      reference = doc(api.db, 'users', uid);
    try {
      await runTransaction(api.db, async (transaction) => {
        const current = (await transaction.get(reference)).data();
        for (const key of ['photoURL', 'backgroundURL'])
          if (fields[key] !== undefined && fields[key] !== (current[key] ?? ''))
            throw new Error(
              '서버 함수가 없어 프로필 사진과 배경화면은 바꿀 수 없습니다.',
            );
        transaction.update(reference, {
          nickname,
          updatedAt: serverTimestamp(),
        });
        transaction.set(doc(api.db, 'public_profiles', uid), {
          uid,
          nickname,
          photoURL: current.photoURL ?? '',
        });
      });
    } catch (cause) {
      throw refused(cause);
    }
    return { saved: true };
  }
  async function uploadImage(file, kind) {
    validateImage(file);
    if (!member.value) throw new Error('일반 계정으로 로그인해 주세요.');
    const api = await getFirebase(),
      reference = storageRef(
        api.storage,
        `users/${user.value.uid}/${kind}-${crypto.randomUUID()}`,
      );
    await uploadBytes(reference, file, { contentType: file.type });
    return getDownloadURL(reference);
  }
  async function changePassword(current, next) {
    const { auth } = await getFirebase();
    if (!member.value) throw new Error('일반 계정으로 로그인해 주세요.');
    if (
      auth.currentUser.providerData.some(
        (item) => item.providerId === 'password',
      )
    )
      await reauthenticateWithCredential(
        auth.currentUser,
        EmailAuthProvider.credential(auth.currentUser.email, current),
      );
    else
      await reauthenticateWithPopup(auth.currentUser, new GoogleAuthProvider());
    await updatePassword(auth.currentUser, next);
  }
  return {
    user,
    profile,
    profiles,
    ready,
    error,
    local,
    member,
    admin,
    init,
    login,
    register,
    google,
    guest,
    saveProfile,
    uploadImage,
    changePassword,
  };
});
