import { mutate } from '@/lib/api';
export class AssignmentContactActions {
  /**
   * Zlecam powiadomienie pracownika o niezwróconych narzędziach na podstawie wybranego wydania.
   * @param id identyfikator wydania narzędzia wskazujący pracownika i sektor magazynu
   * @param requestId identyfikator żądania używany przy kontroli ponowień
   * @returns Promise z odpowiedzią zawierającą id powiadomienia; ponowienie rozpoznaje requestId
   */
  static sendNotification(id: number, requestId: string) {
    return mutate('/inventory/assignments/' + id + '/notification', { requestId });
  }
  /**
   * Zlecam wysłanie przypomnienia z listą narzędzi do prywatnej rozmowy z pracownikiem.
   * @param id identyfikator wydania narzędzia wskazujący pracownika i sektor magazynu
   * @param requestId identyfikator żądania używany przy kontroli ponowień
   * @returns Promise z channelId rozmowy; metoda nie wczytuje historii wiadomości
   */
  static openConversation(id: number, requestId: string) {
    return mutate<{ channelId: number }>('/inventory/assignments/' + id + '/message', {
      requestId,
    });
  }
  /**
   * Rezerwuję punkt integracji poczty; ta metoda nie wysyła jeszcze wiadomości.
   * @param _id identyfikator wydania narzędzia wskazujący pracownika i sektor magazynu
   */
  static sendEmail(_id: number): void {
    /* Future integration. */
  }
}
