-- Documentos: mais formatos aceitos (imagens GIF/BMP/TIFF/HEIF, RTF, LibreOffice ODT/ODS). O conteúdo real de cada
-- arquivo continua conferido no registro (detectarTipoArquivo).
update storage.buckets
   set allowed_mime_types = array[
     'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'image/bmp', 'image/tiff',
     'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/rtf',
     'application/vnd.oasis.opendocument.text',
     'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
     'application/vnd.oasis.opendocument.spreadsheet',
     'text/plain', 'text/csv']
 where id = 'documentos';
