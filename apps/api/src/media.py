import warnings
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, Request
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.datastructures import UploadFile

from .schemas import MediaKind, UploadedMedia

MEDIA_TYPES = {
    "jpg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "mp4": "video/mp4",
    "webm": "video/webm",
}
IMAGE_LIMIT = 8 * 1024 * 1024
VIDEO_LIMIT = 64 * 1024 * 1024
MULTIPART_OVERHEAD = 16 * 1024
CHUNK_SIZE = 64 * 1024
MAX_IMAGE_PIXELS = 20_000_000


def _identify_media(header: bytes) -> tuple[str, MediaKind] | None:
    if header.startswith(b"\xff\xd8\xff"):
        return "jpg", "image"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png", "image"
    if header.startswith(b"RIFF") and header[8:12] == b"WEBP":
        return "webp", "image"
    if header[4:8] == b"ftyp" and 16 <= int.from_bytes(header[:4], "big") <= len(
        header
    ):
        return "mp4", "video"
    if header.startswith(b"\x1a\x45\xdf\xa3") and b"\x42\x82\x84webm" in header:
        return "webm", "video"
    return None


async def save_media(request: Request, directory: Path) -> UploadedMedia:
    if (
        not request.headers.get("content-type", "")
        .lower()
        .startswith("multipart/form-data;")
    ):
        raise HTTPException(415, "Ожидается загрузка файла через multipart/form-data")
    try:
        content_length = int(request.headers.get("content-length", ""))
    except ValueError:
        raise HTTPException(
            411, "Для загрузки файла требуется Content-Length"
        ) from None
    if content_length > VIDEO_LIMIT + MULTIPART_OVERHEAD:
        raise HTTPException(413, "Файл слишком большой")

    async with request.form(max_files=1, max_fields=0) as form:
        upload = form.get("file")
        if not isinstance(upload, UploadFile):
            raise HTTPException(422, "Добавьте файл в поле file")
        header = await upload.read(4096)
        file_type = _identify_media(header)
        if file_type is None:
            raise HTTPException(415, "Поддерживаются JPG, PNG, WebP, MP4 и WebM")
        extension, kind = file_type
        limit = IMAGE_LIMIT if kind == "image" else VIDEO_LIMIT
        if upload.size is not None and upload.size > limit:
            raise HTTPException(413, "Файл слишком большой")

        directory.mkdir(parents=True, exist_ok=True)
        filename = f"{uuid4().hex}.{extension}"
        target = directory / filename
        partial = directory / f".{filename}.part"
        cleaned = directory / f".{filename}.clean"
        try:
            size = len(header)
            with partial.open("xb") as output:
                output.write(header)
                while chunk := await upload.read(CHUNK_SIZE):
                    size += len(chunk)
                    if size > limit:
                        raise HTTPException(413, "Файл слишком большой")
                    output.write(chunk)
            if kind == "image":
                try:
                    with warnings.catch_warnings():
                        warnings.simplefilter("error", Image.DecompressionBombWarning)
                        with Image.open(partial) as image:
                            if image.width * image.height > MAX_IMAGE_PIXELS:
                                raise ValueError("Image dimensions exceed the limit")
                            image.load()
                            if (
                                image.format
                                != {"jpg": "JPEG", "png": "PNG", "webp": "WEBP"}[
                                    extension
                                ]
                            ):
                                raise ValueError("File format does not match")
                            if getattr(image, "n_frames", 1) != 1:
                                raise ValueError("Animated images are not supported")
                            image_format = image.format
                            profile = image.info.get("icc_profile")
                            cleaned_image = ImageOps.exif_transpose(image)
                            cleaned_image.save(
                                cleaned, format=image_format, icc_profile=profile
                            )
                            if cleaned.stat().st_size > IMAGE_LIMIT:
                                raise ValueError("Processed image is too large")
                            cleaned.replace(target)
                except (
                    UnidentifiedImageError,
                    OSError,
                    ValueError,
                    Image.DecompressionBombError,
                    Image.DecompressionBombWarning,
                ):
                    target.unlink(missing_ok=True)
                    raise HTTPException(415, "Invalid image") from None
            else:
                partial.replace(target)
        finally:
            partial.unlink(missing_ok=True)
            cleaned.unlink(missing_ok=True)
    return UploadedMedia(url=f"/media/{filename}", kind=kind)
