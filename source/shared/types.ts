export interface ProfileData {
  name: string;
  avatarUrl: string;
  profileUrl: string;
  bioLinks: string[];
  /** 同一個帳號的另一種網址寫法（Facebook 自訂名稱與 profile.php?id=）；只用來查站上有沒有這個人，不會被新增 */
  alternateUrls?: string[];
}
