#include <stdatomic.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#if defined(_WIN32) || defined(_WIN64)
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
typedef HMODULE dyn_lib_t;
static dyn_lib_t open_lib(const char* name) {
    int needed = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, name, -1, NULL, 0);
    if (needed <= 0) return NULL;
    wchar_t* wpath = (wchar_t*)malloc((size_t)needed * sizeof(wchar_t));
    if (!wpath) return NULL;
    if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, name, -1, wpath, needed) <= 0) {
        free(wpath);
        return NULL;
    }
    dyn_lib_t lib = LoadLibraryW(wpath);
    free(wpath);
    return lib;
}
static void* find_sym(dyn_lib_t lib, const char* sym) { return (void*)GetProcAddress(lib, sym); }
static void close_lib(dyn_lib_t lib) { if (lib) FreeLibrary(lib); }
static SRWLOCK g_dave_lock = SRWLOCK_INIT;
static void dave_lock(void) { AcquireSRWLockExclusive(&g_dave_lock); }
static void dave_unlock(void) { ReleaseSRWLockExclusive(&g_dave_lock); }
#else
#include <dlfcn.h>
#include <pthread.h>
typedef void* dyn_lib_t;
static dyn_lib_t open_lib(const char* name) { return dlopen(name, RTLD_NOW | RTLD_LOCAL); }
static void* find_sym(dyn_lib_t lib, const char* sym) { return dlsym(lib, sym); }
static void close_lib(dyn_lib_t lib) { if (lib) dlclose(lib); }
static pthread_mutex_t g_dave_lock = PTHREAD_MUTEX_INITIALIZER;
static void dave_lock(void) { pthread_mutex_lock(&g_dave_lock); }
static void dave_unlock(void) { pthread_mutex_unlock(&g_dave_lock); }
#endif

typedef void* DAVESessionHandle;
typedef void* DAVECommitResultHandle;
typedef void* DAVEWelcomeResultHandle;
typedef void* DAVEKeyRatchetHandle;
typedef void* DAVEEncryptorHandle;
typedef void* DAVEDecryptorHandle;
typedef void (*DAVEMLSFailureCallback)(const char* source, const char* reason, void* userData);

typedef uint16_t (*fn_max_ver)(void);
typedef void (*fn_free)(void* ptr);
typedef DAVESessionHandle (*fn_sess_create)(void*, const char*, DAVEMLSFailureCallback, void*);
typedef void (*fn_sess_destroy)(DAVESessionHandle);
typedef void (*fn_sess_init)(DAVESessionHandle, uint16_t, uint64_t, const char*);
typedef void (*fn_sess_reset)(DAVESessionHandle);
typedef void (*fn_sess_set_ext)(DAVESessionHandle, const uint8_t*, size_t);
typedef void (*fn_sess_add_user)(DAVESessionHandle, const char*);
typedef void (*fn_sess_rem_user)(DAVESessionHandle, const char*);
typedef void (*fn_sess_key_pkg)(DAVESessionHandle, uint8_t**, size_t*);
typedef void (*fn_sess_proposals)(DAVESessionHandle, const uint8_t*, size_t, uint8_t**, size_t*);
typedef DAVECommitResultHandle (*fn_sess_commit)(DAVESessionHandle, const uint8_t*, size_t);
typedef bool (*fn_commit_failed)(DAVECommitResultHandle);
typedef bool (*fn_commit_ignored)(DAVECommitResultHandle);
typedef void (*fn_commit_destroy)(DAVECommitResultHandle);
typedef DAVEWelcomeResultHandle (*fn_sess_welcome)(DAVESessionHandle, const uint8_t*, size_t);
typedef void (*fn_welcome_destroy)(DAVEWelcomeResultHandle);
typedef DAVEKeyRatchetHandle (*fn_sess_ratchet)(DAVESessionHandle, const char*);
typedef void (*fn_ratchet_destroy)(DAVEKeyRatchetHandle);
typedef DAVEEncryptorHandle (*fn_enc_create)(void);
typedef void (*fn_enc_destroy)(DAVEEncryptorHandle);
typedef void (*fn_enc_set_ratchet)(DAVEEncryptorHandle, DAVEKeyRatchetHandle);
typedef void (*fn_enc_set_pass)(DAVEEncryptorHandle, bool);
typedef void (*fn_enc_assign)(DAVEEncryptorHandle, uint32_t, int);
typedef int (*fn_enc_encrypt)(DAVEEncryptorHandle, int, uint32_t, const uint8_t*, size_t,
    uint8_t*, size_t, size_t*);
typedef DAVEDecryptorHandle (*fn_dec_create)(void);
typedef void (*fn_dec_destroy)(DAVEDecryptorHandle);
typedef void (*fn_dec_set_ratchet)(DAVEDecryptorHandle, DAVEKeyRatchetHandle);
typedef void (*fn_dec_set_pass)(DAVEDecryptorHandle, bool);
typedef int (*fn_dec_decrypt)(DAVEDecryptorHandle, int, const uint8_t*, size_t,
    uint8_t*, size_t, size_t*);

static atomic_int_least32_t g_dave_ready = 0;
static dyn_lib_t g_dave_lib = NULL;
static fn_max_ver g_max_ver = NULL;
static fn_free g_free = NULL;
static fn_sess_create g_sess_create = NULL;
static fn_sess_destroy g_sess_destroy = NULL;
static fn_sess_init g_sess_init = NULL;
static fn_sess_reset g_sess_reset = NULL;
static fn_sess_set_ext g_sess_set_ext = NULL;
static fn_sess_add_user g_sess_add_user = NULL;
static fn_sess_rem_user g_sess_rem_user = NULL;
static fn_sess_key_pkg g_sess_key_pkg = NULL;
static fn_sess_proposals g_sess_proposals = NULL;
static fn_sess_commit g_sess_commit = NULL;
static fn_commit_failed g_commit_failed = NULL;
static fn_commit_ignored g_commit_ignored = NULL;
static fn_commit_destroy g_commit_destroy = NULL;
static fn_sess_welcome g_sess_welcome = NULL;
static fn_welcome_destroy g_welcome_destroy = NULL;
static fn_sess_ratchet g_sess_ratchet = NULL;
static fn_ratchet_destroy g_ratchet_destroy = NULL;
static fn_enc_create g_enc_create = NULL;
static fn_enc_destroy g_enc_destroy = NULL;
static fn_enc_set_ratchet g_enc_set_ratchet = NULL;
static fn_enc_set_pass g_enc_set_pass = NULL;
static fn_enc_assign g_enc_assign = NULL;
static fn_enc_encrypt g_enc_encrypt = NULL;
static fn_dec_create g_dec_create = NULL;
static fn_dec_destroy g_dec_destroy = NULL;
static fn_dec_set_ratchet g_dec_set_ratchet = NULL;
static fn_dec_set_pass g_dec_set_pass = NULL;
static fn_dec_decrypt g_dec_decrypt = NULL;

/* Monotonic generation-tagged token table prevents UAF even if a LibDaveRef is copied past destroy(). */
enum { KIND_SESSION = 1, KIND_ENCRYPTOR = 2, KIND_DECRYPTOR = 3 };

typedef struct {
    uint64_t token;
    void* ptr;
    uint8_t kind;
} dave_entry_t;

static dave_entry_t* g_entries = NULL;
static size_t g_entry_count = 0;
static size_t g_entry_cap = 0;
static uint64_t g_next_token = 1;

static uint64_t register_dave_locked(void* ptr, uint8_t kind) {
    if (!ptr) return 0;
    if (g_entry_count == g_entry_cap) {
        size_t next_cap = g_entry_cap == 0 ? 16 : g_entry_cap * 2;
        if (next_cap < g_entry_cap || next_cap > SIZE_MAX / sizeof(dave_entry_t)) return 0;
        dave_entry_t* grown = (dave_entry_t*)realloc(g_entries, next_cap * sizeof(dave_entry_t));
        if (!grown) return 0;
        g_entries = grown;
        g_entry_cap = next_cap;
    }
    uint64_t token = g_next_token++;
    if (token == 0) token = g_next_token++;
    g_entries[g_entry_count].token = token;
    g_entries[g_entry_count].ptr = ptr;
    g_entries[g_entry_count].kind = kind;
    g_entry_count++;
    return token;
}

static void* lookup_dave_locked(uint64_t token, uint8_t kind) {
    if (token == 0) return NULL;
    for (size_t i = 0; i < g_entry_count; ++i) {
        if (g_entries[i].token == token && g_entries[i].kind == kind) return g_entries[i].ptr;
    }
    return NULL;
}

static void* remove_dave_locked(uint64_t token, uint8_t kind) {
    if (token == 0) return NULL;
    for (size_t i = 0; i < g_entry_count; ++i) {
        if (g_entries[i].token == token && g_entries[i].kind == kind) {
            void* ptr = g_entries[i].ptr;
            g_entries[i] = g_entries[--g_entry_count];
            return ptr;
        }
    }
    return NULL;
}

static char* dup_cstr(const uint8_t* ptr, size_t len) {
    char* out = (char*)malloc(len + 1);
    if (!out) return NULL;
    if (len > 0 && ptr) memcpy(out, ptr, len);
    out[len] = '\0';
    return out;
}

static int32_t bind_dave_symbols_locked(dyn_lib_t lib) {
    fn_max_ver mv = (fn_max_ver)find_sym(lib, "daveMaxSupportedProtocolVersion");
    fn_free fr = (fn_free)find_sym(lib, "daveFree");
    fn_sess_create sc = (fn_sess_create)find_sym(lib, "daveSessionCreate");
    fn_sess_destroy sd = (fn_sess_destroy)find_sym(lib, "daveSessionDestroy");
    fn_sess_init si = (fn_sess_init)find_sym(lib, "daveSessionInit");
    fn_sess_reset sr = (fn_sess_reset)find_sym(lib, "daveSessionReset");
    fn_sess_set_ext se = (fn_sess_set_ext)find_sym(lib, "daveSessionSetExternalSender");
    fn_sess_add_user sau = (fn_sess_add_user)find_sym(lib, "daveSessionAddRecognizedUser");
    fn_sess_rem_user sru = (fn_sess_rem_user)find_sym(lib, "daveSessionRemoveRecognizedUser");
    fn_sess_key_pkg skp = (fn_sess_key_pkg)find_sym(lib, "daveSessionGetMarshalledKeyPackage");
    fn_sess_proposals sp = (fn_sess_proposals)find_sym(lib, "daveSessionProcessProposals");
    fn_sess_commit scm = (fn_sess_commit)find_sym(lib, "daveSessionProcessCommit");
    fn_commit_failed cf = (fn_commit_failed)find_sym(lib, "daveCommitResultIsFailed");
    fn_commit_ignored ci = (fn_commit_ignored)find_sym(lib, "daveCommitResultIsIgnored");
    fn_commit_destroy cd = (fn_commit_destroy)find_sym(lib, "daveCommitResultDestroy");
    fn_sess_welcome sw = (fn_sess_welcome)find_sym(lib, "daveSessionProcessWelcome");
    fn_welcome_destroy wd = (fn_welcome_destroy)find_sym(lib, "daveWelcomeResultDestroy");
    fn_sess_ratchet srt = (fn_sess_ratchet)find_sym(lib, "daveSessionGetKeyRatchet");
    fn_ratchet_destroy rd = (fn_ratchet_destroy)find_sym(lib, "daveKeyRatchetDestroy");
    fn_enc_create ec = (fn_enc_create)find_sym(lib, "daveEncryptorCreate");
    fn_enc_destroy ed = (fn_enc_destroy)find_sym(lib, "daveEncryptorDestroy");
    fn_enc_set_ratchet esr = (fn_enc_set_ratchet)find_sym(lib, "daveEncryptorSetKeyRatchet");
    fn_enc_set_pass esp = (fn_enc_set_pass)find_sym(lib, "daveEncryptorSetPassthroughMode");
    fn_enc_assign ea = (fn_enc_assign)find_sym(lib, "daveEncryptorAssignSsrcToCodec");
    fn_enc_encrypt ee = (fn_enc_encrypt)find_sym(lib, "daveEncryptorEncrypt");
    fn_dec_create dc = (fn_dec_create)find_sym(lib, "daveDecryptorCreate");
    fn_dec_destroy dd = (fn_dec_destroy)find_sym(lib, "daveDecryptorDestroy");
    fn_dec_set_ratchet dsr = (fn_dec_set_ratchet)find_sym(lib, "daveDecryptorTransitionToKeyRatchet");
    fn_dec_set_pass dsp = (fn_dec_set_pass)find_sym(lib, "daveDecryptorTransitionToPassthroughMode");
    fn_dec_decrypt de = (fn_dec_decrypt)find_sym(lib, "daveDecryptorDecrypt");
    /* Require sau and sru so libdave v1.1.1-v1.2.2 (incompatible 7-arg/5-arg ABI) fail cleanly with -2. */
    if (!mv || !fr || !sc || !sd || !si || !sr || !se || !sau || !sru || !skp || !sp || !scm || !cf || !ci ||
        !cd || !sw || !wd || !srt || !rd || !ec || !ed || !esr || !esp || !ea || !ee ||
        !dc || !dd || !dsr || !dsp || !de) {
        return -2;
    }
    if (g_dave_lib != NULL) {
        return (g_dave_lib == lib) ? 0 : -1;
    }
    g_max_ver = mv; g_free = fr;
    g_sess_create = sc; g_sess_destroy = sd; g_sess_init = si; g_sess_reset = sr;
    g_sess_set_ext = se; g_sess_add_user = sau; g_sess_rem_user = sru;
    g_sess_key_pkg = skp; g_sess_proposals = sp; g_sess_commit = scm;
    g_commit_failed = cf; g_commit_ignored = ci; g_commit_destroy = cd;
    g_sess_welcome = sw; g_welcome_destroy = wd;
    g_sess_ratchet = srt; g_ratchet_destroy = rd;
    g_enc_create = ec; g_enc_destroy = ed; g_enc_set_ratchet = esr;
    g_enc_set_pass = esp; g_enc_assign = ea; g_enc_encrypt = ee;
    g_dec_create = dc; g_dec_destroy = dd; g_dec_set_ratchet = dsr;
    g_dec_set_pass = dsp; g_dec_decrypt = de;
    g_dave_lib = lib;
    atomic_store_explicit(&g_dave_ready, 1, memory_order_release);
    return 0;
}

int32_t sanguicord_dave_load(const uint8_t* path, size_t path_len) {
    dave_lock();
    if (path && path_len > 0) {
        if (memchr(path, '\0', path_len) != NULL) { dave_unlock(); return -1; }
        char* cpath = dup_cstr(path, path_len);
        if (!cpath) { dave_unlock(); return -1; }
        dyn_lib_t lib = open_lib(cpath);
        free(cpath);
        if (!lib) { dave_unlock(); return -1; }
        if (g_dave_lib != NULL) {
            int32_t rc = (lib == g_dave_lib) ? 0 : -1;
            close_lib(lib);
            dave_unlock();
            return rc;
        }
        int32_t rc = bind_dave_symbols_locked(lib);
        if (rc != 0) close_lib(lib);
        dave_unlock();
        return rc;
    }
    if (g_dave_lib != NULL) { dave_unlock(); return 0; }
#if defined(_WIN32) || defined(_WIN64)
    const char* candidates[] = { "dave.dll", "libdave.dll", NULL };
#elif defined(__APPLE__)
    const char* candidates[] = { "libdave.dylib", "/opt/homebrew/lib/libdave.dylib", NULL };
#else
    const char* candidates[] = { "libdave.so", NULL };
#endif
    int32_t probe_rc = -1;
    for (int i = 0; candidates[i] != NULL; ++i) {
        dyn_lib_t lib = open_lib(candidates[i]);
        if (lib) {
            int32_t rc = bind_dave_symbols_locked(lib);
            if (rc == 0) { dave_unlock(); return 0; }
            if (rc == -2) probe_rc = -2;
            close_lib(lib);
        }
    }
    dave_unlock();
    return probe_rc;
}

int32_t sanguicord_dave_is_loaded(void) {
    return atomic_load_explicit(&g_dave_ready, memory_order_acquire) != 0 ? 1 : 0;
}

uint16_t sanguicord_dave_max_version(void) {
    dave_lock();
    uint16_t v = g_max_ver ? g_max_ver() : 0;
    dave_unlock();
    return v;
}

uint64_t sanguicord_dave_session_create(const uint8_t* auth_id, size_t auth_len) {
    dave_lock();
    if (!g_sess_create) { dave_unlock(); return 0; }
    char* sid = NULL;
    if (auth_id && auth_len > 0) {
        sid = dup_cstr(auth_id, auth_len);
        if (!sid) { dave_unlock(); return 0; }
    }
    DAVESessionHandle h = g_sess_create(NULL, sid, NULL, NULL);
    free(sid);
    uint64_t token = register_dave_locked(h, KIND_SESSION);
    if (token == 0 && h && g_sess_destroy) g_sess_destroy(h);
    dave_unlock();
    return token;
}

void sanguicord_dave_session_destroy(uint64_t h) {
    dave_lock();
    DAVESessionHandle ptr = (DAVESessionHandle)remove_dave_locked(h, KIND_SESSION);
    if (ptr && g_sess_destroy) g_sess_destroy(ptr);
    dave_unlock();
}

int32_t sanguicord_dave_session_init(uint64_t h, uint16_t ver, uint64_t group_id,
    const uint8_t* user_id, size_t user_len) {
    if (!user_id || user_len == 0) return -1;
    dave_lock();
    DAVESessionHandle ptr = (DAVESessionHandle)lookup_dave_locked(h, KIND_SESSION);
    if (!ptr || !g_sess_init) { dave_unlock(); return -1; }
    char* uid = dup_cstr(user_id, user_len);
    if (!uid) { dave_unlock(); return -1; }
    g_sess_init(ptr, ver, group_id, uid);
    free(uid);
    dave_unlock();
    return 0;
}

void sanguicord_dave_session_reset(uint64_t h) {
    dave_lock();
    DAVESessionHandle ptr = (DAVESessionHandle)lookup_dave_locked(h, KIND_SESSION);
    if (ptr && g_sess_reset) g_sess_reset(ptr);
    dave_unlock();
}

int32_t sanguicord_dave_session_set_external_sender(uint64_t h, const uint8_t* data, size_t len) {
    if (!data || len == 0) return -1;
    dave_lock();
    DAVESessionHandle ptr = (DAVESessionHandle)lookup_dave_locked(h, KIND_SESSION);
    if (!ptr || !g_sess_set_ext) { dave_unlock(); return -1; }
    g_sess_set_ext(ptr, data, len);
    dave_unlock();
    return 0;
}

int32_t sanguicord_dave_session_add_user(uint64_t h, const uint8_t* user_id, size_t len) {
    if (!user_id || len == 0) return -1;
    dave_lock();
    DAVESessionHandle ptr = (DAVESessionHandle)lookup_dave_locked(h, KIND_SESSION);
    if (!ptr || !g_sess_add_user) { dave_unlock(); return -1; }
    char* uid = dup_cstr(user_id, len);
    if (!uid) { dave_unlock(); return -1; }
    g_sess_add_user(ptr, uid);
    free(uid);
    dave_unlock();
    return 0;
}

int32_t sanguicord_dave_session_remove_user(uint64_t h, const uint8_t* user_id, size_t len) {
    if (!user_id || len == 0) return -1;
    dave_lock();
    DAVESessionHandle ptr = (DAVESessionHandle)lookup_dave_locked(h, KIND_SESSION);
    if (!ptr || !g_sess_rem_user) { dave_unlock(); return -1; }
    char* uid = dup_cstr(user_id, len);
    if (!uid) { dave_unlock(); return -1; }
    g_sess_rem_user(ptr, uid);
    free(uid);
    dave_unlock();
    return 0;
}

int32_t sanguicord_dave_session_key_package(uint64_t h, uint8_t* out, size_t out_cap) {
    if (!out) return -1;
    dave_lock();
    DAVESessionHandle ptr = (DAVESessionHandle)lookup_dave_locked(h, KIND_SESSION);
    if (!ptr || !g_sess_key_pkg || !g_free) { dave_unlock(); return -1; }
    uint8_t* pkg = NULL;
    size_t len = 0;
    g_sess_key_pkg(ptr, &pkg, &len);
    if (!pkg || len == 0) { if (pkg) g_free(pkg); dave_unlock(); return 0; }
    if (len > out_cap || len > 0x7FFFFFFF) { g_free(pkg); dave_unlock(); return -2; }
    memcpy(out, pkg, len);
    g_free(pkg);
    dave_unlock();
    return (int32_t)len;
}

int32_t sanguicord_dave_session_process_proposals(uint64_t h, const uint8_t* data, size_t len,
    uint8_t* out, size_t out_cap) {
    if (!data || !out) return -1;
    dave_lock();
    DAVESessionHandle ptr = (DAVESessionHandle)lookup_dave_locked(h, KIND_SESSION);
    if (!ptr || !g_sess_proposals || !g_free) { dave_unlock(); return -1; }
    uint8_t* cw = NULL;
    size_t cw_len = 0;
    g_sess_proposals(ptr, data, len, &cw, &cw_len);
    if (!cw || cw_len == 0) { if (cw) g_free(cw); dave_unlock(); return 0; }
    if (cw_len > out_cap || cw_len > 0x7FFFFFFF) { g_free(cw); dave_unlock(); return -2; }
    memcpy(out, cw, cw_len);
    g_free(cw);
    dave_unlock();
    return (int32_t)cw_len;
}

int32_t sanguicord_dave_session_process_commit(uint64_t h, const uint8_t* data, size_t len) {
    if (!data) return -1;
    dave_lock();
    DAVESessionHandle ptr = (DAVESessionHandle)lookup_dave_locked(h, KIND_SESSION);
    if (!ptr || !g_sess_commit) { dave_unlock(); return -1; }
    DAVECommitResultHandle res = g_sess_commit(ptr, data, len);
    if (!res) { dave_unlock(); return -1; }
    int32_t status = g_commit_failed(res) ? -1 : (g_commit_ignored(res) ? 1 : 0);
    g_commit_destroy(res);
    dave_unlock();
    return status;
}

int32_t sanguicord_dave_session_process_welcome(uint64_t h, const uint8_t* data, size_t len) {
    if (!data) return -1;
    dave_lock();
    DAVESessionHandle ptr = (DAVESessionHandle)lookup_dave_locked(h, KIND_SESSION);
    if (!ptr || !g_sess_welcome) { dave_unlock(); return -1; }
    DAVEWelcomeResultHandle res = g_sess_welcome(ptr, data, len);
    if (!res) { dave_unlock(); return -1; }
    g_welcome_destroy(res);
    dave_unlock();
    return 0;
}

uint64_t sanguicord_dave_encryptor_create(void) {
    dave_lock();
    if (!g_enc_create) { dave_unlock(); return 0; }
    DAVEEncryptorHandle h = g_enc_create();
    uint64_t token = register_dave_locked(h, KIND_ENCRYPTOR);
    if (token == 0 && h && g_enc_destroy) g_enc_destroy(h);
    dave_unlock();
    return token;
}

void sanguicord_dave_encryptor_destroy(uint64_t h) {
    dave_lock();
    DAVEEncryptorHandle ptr = (DAVEEncryptorHandle)remove_dave_locked(h, KIND_ENCRYPTOR);
    if (ptr && g_enc_destroy) g_enc_destroy(ptr);
    dave_unlock();
}

int32_t sanguicord_dave_encryptor_bind_ratchet(uint64_t enc, uint64_t sess,
    const uint8_t* user_id, size_t len, uint32_t ssrc) {
    if (!user_id || len == 0) return -1;
    dave_lock();
    DAVEEncryptorHandle enc_ptr = (DAVEEncryptorHandle)lookup_dave_locked(enc, KIND_ENCRYPTOR);
    DAVESessionHandle sess_ptr = (DAVESessionHandle)lookup_dave_locked(sess, KIND_SESSION);
    if (!enc_ptr || !sess_ptr || !g_sess_ratchet || !g_enc_set_ratchet) { dave_unlock(); return -1; }
    char* uid = dup_cstr(user_id, len);
    if (!uid) { dave_unlock(); return -1; }
    DAVEKeyRatchetHandle kr = g_sess_ratchet(sess_ptr, uid);
    free(uid);
    if (!kr) { dave_unlock(); return -1; }
    g_enc_assign(enc_ptr, ssrc, 0); /* 0 = DAVE_CODEC_OPUS */
    g_enc_set_pass(enc_ptr, false);
    g_enc_set_ratchet(enc_ptr, kr);
    g_ratchet_destroy(kr);
    dave_unlock();
    return 0;
}

int32_t sanguicord_dave_encryptor_encrypt_opus(uint64_t enc, uint32_t ssrc,
    const uint8_t* plain, size_t plain_len, uint8_t* out, size_t out_cap) {
    if (!plain || !out) return -1;
    dave_lock();
    DAVEEncryptorHandle enc_ptr = (DAVEEncryptorHandle)lookup_dave_locked(enc, KIND_ENCRYPTOR);
    if (!enc_ptr || !g_enc_encrypt) { dave_unlock(); return -1; }
    size_t written = 0;
    int rc = g_enc_encrypt(enc_ptr, 0, ssrc, plain, plain_len, out, out_cap, &written);
    dave_unlock();
    if (rc != 0 || written > 0x7FFFFFFF) return -1;
    return (int32_t)written;
}

uint64_t sanguicord_dave_decryptor_create(void) {
    dave_lock();
    if (!g_dec_create) { dave_unlock(); return 0; }
    DAVEDecryptorHandle h = g_dec_create();
    uint64_t token = register_dave_locked(h, KIND_DECRYPTOR);
    if (token == 0 && h && g_dec_destroy) g_dec_destroy(h);
    dave_unlock();
    return token;
}

void sanguicord_dave_decryptor_destroy(uint64_t h) {
    dave_lock();
    DAVEDecryptorHandle ptr = (DAVEDecryptorHandle)remove_dave_locked(h, KIND_DECRYPTOR);
    if (ptr && g_dec_destroy) g_dec_destroy(ptr);
    dave_unlock();
}

int32_t sanguicord_dave_decryptor_bind_ratchet(uint64_t dec, uint64_t sess,
    const uint8_t* user_id, size_t len) {
    if (!user_id || len == 0) return -1;
    dave_lock();
    DAVEDecryptorHandle dec_ptr = (DAVEDecryptorHandle)lookup_dave_locked(dec, KIND_DECRYPTOR);
    DAVESessionHandle sess_ptr = (DAVESessionHandle)lookup_dave_locked(sess, KIND_SESSION);
    if (!dec_ptr || !sess_ptr || !g_sess_ratchet || !g_dec_set_ratchet) { dave_unlock(); return -1; }
    char* uid = dup_cstr(user_id, len);
    if (!uid) { dave_unlock(); return -1; }
    DAVEKeyRatchetHandle kr = g_sess_ratchet(sess_ptr, uid);
    free(uid);
    if (!kr) { dave_unlock(); return -1; }
    g_dec_set_pass(dec_ptr, false);
    g_dec_set_ratchet(dec_ptr, kr);
    g_ratchet_destroy(kr);
    dave_unlock();
    return 0;
}

int32_t sanguicord_dave_decryptor_decrypt_opus(uint64_t dec,
    const uint8_t* cipher, size_t cipher_len, uint8_t* out, size_t out_cap) {
    if (!cipher || !out) return -1;
    dave_lock();
    DAVEDecryptorHandle dec_ptr = (DAVEDecryptorHandle)lookup_dave_locked(dec, KIND_DECRYPTOR);
    if (!dec_ptr || !g_dec_decrypt) { dave_unlock(); return -1; }
    size_t written = 0;
    int rc = g_dec_decrypt(dec_ptr, 0, cipher, cipher_len, out, out_cap, &written);
    dave_unlock();
    if (rc != 0 || written > 0x7FFFFFFF) return -1;
    return (int32_t)written;
}
