import base64
import binascii
import ctypes
import os
from ctypes import wintypes


class SecretStorageError(RuntimeError):
    pass


class _DataBlob(ctypes.Structure):
    _fields_ = [
        ("cbData", wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_ubyte)),
    ]


_CRYPTPROTECT_UI_FORBIDDEN = 0x1


def _dpapi_transform(data: bytes, decrypt: bool) -> bytes:
    if os.name != "nt":
        raise SecretStorageError("Windows DPAPI is available only on Windows")

    crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    local_free = kernel32.LocalFree
    local_free.argtypes = [ctypes.c_void_p]
    local_free.restype = ctypes.c_void_p

    input_buffer = ctypes.create_string_buffer(data)
    input_blob = _DataBlob(
        len(data),
        ctypes.cast(input_buffer, ctypes.POINTER(ctypes.c_ubyte)),
    )
    output_blob = _DataBlob()
    description = wintypes.LPWSTR()

    if decrypt:
        transform = crypt32.CryptUnprotectData
        transform.argtypes = [
            ctypes.POINTER(_DataBlob),
            ctypes.POINTER(wintypes.LPWSTR),
            ctypes.POINTER(_DataBlob),
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(_DataBlob),
        ]
        transform.restype = wintypes.BOOL
        succeeded = transform(
            ctypes.byref(input_blob),
            ctypes.byref(description),
            None,
            None,
            None,
            _CRYPTPROTECT_UI_FORBIDDEN,
            ctypes.byref(output_blob),
        )
    else:
        transform = crypt32.CryptProtectData
        transform.argtypes = [
            ctypes.POINTER(_DataBlob),
            wintypes.LPCWSTR,
            ctypes.POINTER(_DataBlob),
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(_DataBlob),
        ]
        transform.restype = wintypes.BOOL
        succeeded = transform(
            ctypes.byref(input_blob),
            "Sablin Finance T-Invest token",
            None,
            None,
            None,
            _CRYPTPROTECT_UI_FORBIDDEN,
            ctypes.byref(output_blob),
        )

    if not succeeded:
        error_code = ctypes.get_last_error()
        raise SecretStorageError(f"Windows DPAPI operation failed ({error_code})")

    try:
        return ctypes.string_at(output_blob.pbData, output_blob.cbData)
    finally:
        local_free(output_blob.pbData)
        if description:
            local_free(ctypes.cast(description, ctypes.c_void_p))


def encrypt_secret(secret: str) -> str:
    encrypted = _dpapi_transform(secret.encode("utf-8"), decrypt=False)
    return base64.b64encode(encrypted).decode("ascii")


def decrypt_secret(ciphertext: str) -> str:
    try:
        encrypted = base64.b64decode(ciphertext, validate=True)
    except (binascii.Error, ValueError) as error:
        raise SecretStorageError("Stored encrypted token is invalid") from error
    decrypted = _dpapi_transform(encrypted, decrypt=True)
    try:
        return decrypted.decode("utf-8")
    except UnicodeDecodeError as error:
        raise SecretStorageError("Decrypted token is not valid UTF-8") from error
