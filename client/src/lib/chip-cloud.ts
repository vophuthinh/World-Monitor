/** `tech_infra` is the bucket of every general tech feed; the "Chip · Cloud" tab keeps only titles on that subject. */
const CHIP_CLOUD_RE =
  /(?<![\p{L}\p{N}])(chips?|chipmakers?|semiconductors?|foundry|wafers?|gpus?|cpus?|npus?|processors?|snapdragon|tsmc|nvidia|amd|intel|qualcomm|mediatek|broadcom|asml|dram|nand|hbm|cloud|data ?cent(er|re)s?|aws|azure|kubernetes|servers?|bán dẫn|vi mạch|vi xử lý|đám mây|trung tâm dữ liệu|máy chủ)(?![\p{L}\p{N}])|芯片|半导体|晶圆|算力|云计算|云服务|数据中心|服务器|半導体|データセンター|クラウド(?![・\s]*(?:ファンディング|ワークス))|サーバー/iu;

export function isChipCloudItem(item: { title: string; originalTitle?: string }): boolean {
  return CHIP_CLOUD_RE.test(item.title) || CHIP_CLOUD_RE.test(item.originalTitle ?? '');
}
